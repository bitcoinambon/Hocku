"""Verify the disabled strategy build and the adapter boundary on a local node."""

import json
import os
import re
import shutil
import subprocess
from uuid import uuid4

from check_local import FEE, FORWARDER, PACKAGE, run_local


ADAPTER = "gno.land/r/demo/hocku_strategy_probe"
CONFIGURED = os.environ.get("HOCKU_TEST_STRATEGY") == "1"


def prepare(workspace, fixtures):
    package = workspace / "hocku"
    if not CONFIGURED:
        (package / "custody_fixture.gno").unlink()
        (workspace / "forwarder/forward.gno").write_text("package hocku_accounting_forward\n")
        return

    prepare_configured(workspace, fixtures)


def prepare_configured(workspace, fixtures):
    package = workspace / "hocku"
    strategy = package / "strategy.gno"
    strategy.write_text(strategy.read_text().replace('deployedAdapterPath     = ""', f'deployedAdapterPath     = "{ADAPTER}"')
                        .replace('deployedAdapterRevision = ""', 'deployedAdapterRevision = "test-v1"'))
    identity = package / "invoice_read.gno"
    identity.write_text(identity.read_text().replace('deployedStrategyID     = "unconfigured"', 'deployedStrategyID   = "local-strategy-test"')
                        .replace('deployedStrategyMode   = "unconfigured"', 'deployedStrategyMode = "external"'))
    shutil.copyfile(fixtures / "strategy_bridge.gno.fixture", package / "strategy_bridge.gno")
    shutil.copyfile(fixtures / "strategy_hocku.gno.fixture", package / "strategy_test_entrypoints.gno")
    adapter = workspace / "strategy_adapter"
    adapter.mkdir()
    (adapter / "gnomod.toml").write_text(f'module = "{ADAPTER}"\ngno = "0.9"\n')
    shutil.copyfile(fixtures / "strategy_adapter.gno.fixture", adapter / "adapter.gno")
    with (workspace / "forwarder/forward.gno").open("a") as forwarder:
        forwarder.write("""
func Deploy(cur realm, request string) string {
    return hocku.DeployReserve(cross(cur), 1000000, 1000000, 999999999, request)
}
""")


def check_strategy(key, home, rpc, chain, password):
    listing = subprocess.check_output([key, "list", "-home", str(home)], text=True)
    owners = {name: re.search(rf"\b{name}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", listing)[1]
              for name in ("alice", "bob")}
    alice, bob = owners["alice"], owners["bob"]

    def query(route, data=None):
        args = [key, "query", route, "-remote", rpc]
        if data is not None:
            args += ["-data", data]
        return subprocess.check_output(args, text=True, timeout=12)

    def evaluate(expression, package=PACKAGE):
        return query("vm/qeval", f"{package}.{expression}")

    def read_string(value):
        matched = re.search(r'\(("(?:[^"\\]|\\.)*") string\)', value)
        assert matched, value
        return json.loads(matched[1])

    def call(method, *args, signer="alice", send="", package=PACKAGE, expected=None):
        command = [key, "maketx", "call", "-home", str(home), "-remote", rpc, "-chainid", chain,
                   "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "25000000", "-simulate", "skip",
                   "-insecure-password-stdin", "-pkgpath", package, "-func", method, "-send", send]
        for arg in args:
            command += ["-args", str(arg)]
        tx = subprocess.run([*command, signer], input=password, text=True, capture_output=True, timeout=25)
        output = tx.stdout + tx.stderr
        if expected:
            assert tx.returncode != 0 and expected in output and "deliver transaction failed" in output, output
        else:
            assert tx.returncode == 0, output
        assert re.search(r"TX HASH:\s+\S+", output), output
        return output

    def balance(address):
        match = re.search(r"(\d+)ugnot\b", query(f"bank/balances/{address}"))
        return int(match[1]) if match else 0

    def account(address):
        text = evaluate(f'GetAccount(address("{address}"))')
        return tuple(int(value) for value in re.findall(r"\((-?\d+) int64\)", text))

    def nonce():
        return f"hocku:{uuid4()}"

    def invoice(amount, bps):
        id = read_string(call("CreateInvoice", amount, bps, 0, nonce()))
        call("PayInvoice", id, nonce(), signer="bob", send=f"{amount}ugnot")
        return json.loads(read_string(evaluate(f'GetInvoiceJSON("{id}")')))

    def deploy(amount=20_000_000, minimum=18_000_000, deadline=999_999_999, expected=None):
        return call("DeployReserve", amount, minimum, deadline, nonce(), expected=expected)

    identity = json.loads(read_string(evaluate("DeploymentIdentityJSON()")))
    custody = identity["address"]
    assert account(alice) == (0, 0, 0, 0)
    assert invoice(25_000_000, 10_000)["status"] == "paid"
    assert account(alice) == (25_000_000, 0, 0, 0)

    if not CONFIGURED:
        assert identity["strategyMode"] == "unconfigured"
        deploy(expected="strategy_unavailable")
        assert account(alice) == (25_000_000, 0, 0, 0) and balance(custody) == 25_000_000
        assert "(false bool)" in evaluate(f'QuoteStrategy(address("{alice}")).Available')
        assert invoice(100_000_000, 2_000)["payment"]["reserve"] == "20000000"
        assert account(alice) == (45_000_000, 0, 0, 0) and balance(custody) == 45_000_000
        print("PASS: shipped bridge rejected deployment without moving funds; both invoices settled")
        return

    assert identity["strategyMode"] == "external" and identity["strategyId"] == "local-strategy-test"
    adapter_address = re.search(r'g1[a-z0-9]{38}', query("vm/qeval", f'{ADAPTER}.Address()'))
    assert adapter_address, "local adapter address unavailable"
    adapter_address = adapter_address[0]

    def control(mode):
        call("SetControl", mode, package=ADAPTER)

    def snapshot():
        return (account(alice), account(bob), balance(custody), balance(adapter_address),
                read_string(evaluate("State()", ADAPTER)))

    opening = snapshot()
    assert opening == ((25_000_000, 0, 0, 0), (0, 0, 0, 0), 25_000_000, 0, "0,0")
    deploy(amount=26_000_000, expected="insufficient_idle_balance")
    deploy(deadline=1, expected="strategy_deadline_expired")
    call("Deploy", nonce(), package=FORWARDER, expected="unauthorized")
    call("TestStrategyReentry", expected="strategy_operation_in_progress")
    call("Deposit", alice, 1, 1, signer="bob", package=ADAPTER, expected="unauthorized_adapter_caller")
    for mode, reason in (
        ("wrong_revision", "strategy_binding_mismatch"),
        ("after_deposit", "test_failure_after_adapter_deposit"),
        ("wrong_basis", "invalid_strategy_deposit"),
        ("wrong_owner", "invalid_strategy_deposit"),
        ("wrong_asset", "invalid_strategy_deposit"),
        ("low_deposit_quote", "strategy_deposit_below_minimum"),
        ("paused", "test_deposits_paused"),
    ):
        control(mode)
        deploy(expected=reason)
        assert snapshot() == opening
    print("PASS: binding, owner, direct adapter denial and post-mutation deposit rollback")

    paid = invoice(1_000_000, 2_000)
    assert paid["payment"]["spendable"] == "800000" and paid["payment"]["reserve"] == "200000"
    print("PASS: invoice settled while the adapter was refusing deposits")
    control("")
    opening = snapshot()
    deploy(minimum=19_000_000, expected="strategy_deposit_below_minimum")
    assert snapshot() == opening
    reference = read_string(deploy())
    assert snapshot() == ((7_200_000, 0, 0, 18_000_000), (0, 0, 0, 0), 7_200_000, 18_000_000, "1,18000000")
    assert alice in evaluate(f'Owner("{reference}")', ADAPTER)
    deploy(amount=1_000_000, minimum=1_000_000, expected="active_strategy_position")

    def quote(field):
        return evaluate(f'QuoteStrategy(address("{alice}")).{field}')

    assert "(true bool)" in quote("Available") and "(18000000 int64)" in quote("NetUgnot")
    control("quote_off")
    assert "(false bool)" in quote("Available")
    control("quote_bad_asset")
    assert "(false bool)" in quote("Available")
    control("quote_zero")
    assert "(true bool)" in quote("Available") and "(0 int64)" in quote("NetUgnot")
    print("PASS: 20 GNOT requested, 2 returned, 18 backed basis; unavailable quote distinct from zero")

    control("")
    call("TestRedeemReserve", alice, 1_000_000, 1_000_000, "false", signer="bob", expected="unauthorized")
    call("Redeem", alice, reference, 1_000_000, 0, "false", signer="bob",
         package=ADAPTER, expected="unauthorized_adapter_caller")
    opening = snapshot()
    for mode, reason in (
        ("redeem_bad_amount", "invalid_strategy_redemption"),
        ("redeem_stays_open", "invalid_strategy_position_after_redemption"),
        ("redeem_panic", "test_failure_after_adapter_redemption"),
    ):
        control(mode)
        call("TestRedeemReserve", alice, 0, 0, "true", expected=reason)
        assert snapshot() == opening
    control("")
    call("TestRedeemReserve", alice, 0, 18_000_001, "true", expected="strategy_payout_below_minimum")
    assert snapshot() == opening
    call("TestRedeemReserve", alice, 1_000_000, 1_000_000, "false")
    assert snapshot() == ((8_200_000, 0, 0, 18_000_000), (0, 0, 0, 0), 8_200_000, 17_000_000, "1,17000000")
    control("paused")
    call("TakeIdle", 1_000_000)
    call("TestRedeemReserve", alice, 0, 17_000_000, "true")
    assert snapshot() == ((24_200_000, 0, 0, 0), (0, 0, 0, 0), 24_200_000, 0, "1,0")
    control("")
    read_string(deploy(amount=3_000_000, minimum=1_000_000))
    assert "(2 uint64)" in quote("Version")
    print("PASS: actual partial/full ugnot receipts, rollback on bad payout/closure, exit and idle withdrawal during pause, fresh version on redeploy")


if __name__ == "__main__":
    run_local(check_strategy, __doc__, prepare=prepare, port=29661)
