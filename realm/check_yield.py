"""Verify the funded Simulation-mode strategy with signed local transactions."""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

from check_local import FEE, FORWARDER, PACKAGE, run_local


FIXTURE = "gno.land/r/demo/hocku_fixture"
STRATEGY_ID = "onyx-fixture-v1"
REVISION = "local-development"
GNOT = 1_000_000


def configure(workspace, addresses):
    package = workspace / "hocku"
    strategy = package / "strategy.gno"
    strategy.write_text(
        strategy.read_text()
        .replace('deployedAdapterPath     = ""', f'deployedAdapterPath     = "{FIXTURE}"')
        .replace('deployedAdapterRevision = ""', f'deployedAdapterRevision = "{REVISION}"')
    )
    identity = package / "invoice_read.gno"
    identity.write_text(
        identity.read_text()
        .replace('deployedStrategyID     = "unconfigured"', f'deployedStrategyID   = "{STRATEGY_ID}"')
        .replace('deployedStrategyMode   = "unconfigured"', 'deployedStrategyMode = "simulation"')
    )
    shutil.copyfile(realm / "testdata/simulation_bridge.gno.fixture", package / "strategy_bridge.gno")

    fixture = (realm / "fixture/fixture.gno").read_text()
    fixture = re.sub(r'operator\s*=\s*""', f'operator   = "{addresses["alice"]}"', fixture, count=1)
    fixture_package = workspace / "fixture"
    fixture_package.mkdir()
    (fixture_package / "gnomod.toml").write_text(f'module = "{FIXTURE}"\ngno = "0.9"\n')
    (fixture_package / "fixture.gno").write_text(fixture)

    with (workspace / "forwarder/forward.gno").open("a") as forwarder:
        forwarder.write("""
func Deploy(cur realm, request string) string {
    return hocku.DeployReserve(cross(cur), 1000000, 1000000, 999999999, request)
}
""")


realm = Path(__file__).resolve().parent


def check_yield(key, home, rpc, chain, password):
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

    def read_int(value):
        matched = re.search(r"\((\d+) int64\)", value)
        assert matched, value
        return int(matched[1])

    def read_uint(value):
        matched = re.search(r"\((\d+) uint64\)", value)
        assert matched, value
        return int(matched[1])

    def run(key_kind, extra, signer, expected=None):
        command = [key, "maketx", key_kind, "-home", str(home), "-remote", rpc, "-chainid", chain,
                   "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "25000000", "-simulate", "skip",
                   "-insecure-password-stdin", *extra]
        tx = subprocess.run([*command, signer], input=password, text=True, capture_output=True, timeout=30)
        output = tx.stdout + tx.stderr
        if expected:
            assert tx.returncode != 0 and expected in output and "deliver transaction failed" in output, output
        else:
            assert tx.returncode == 0, output
        assert re.search(r"TX HASH:\s+\S+", output), output
        return output

    def call(method, *args, signer="alice", send="", package=PACKAGE, expected=None):
        extra = ["-pkgpath", package, "-func", method]
        for arg in args:
            extra += ["-args", str(arg)]
        if send:
            extra += ["-send", send]
        return run("call", extra, signer, expected)

    def send(to, amount, signer="alice"):
        return run("send", ["-to", to, "-send", f"{amount}ugnot"], signer)

    def balance(address):
        match = re.search(r"(\d+)ugnot\b", query(f"bank/balances/{address}"))
        return int(match[1]) if match else 0

    def account(address):
        text = evaluate(f'GetAccount(address("{address}"))')
        return tuple(int(value) for value in re.findall(r"\((-?\d+) int64\)", text))

    def fixture_state():
        return tuple(int(value) for value in read_string(evaluate("State()", FIXTURE)).split(","))

    def fixture_balance():
        return read_int(evaluate("Balance()", FIXTURE))

    def fixture_unallocated():
        return read_int(evaluate("Unallocated()", FIXTURE))

    def quote_int(field):
        return read_int(evaluate(f'QuoteSweep(address("{alice}")).{field}'))

    def quote_uint(field):
        return read_uint(evaluate(f'QuoteSweep(address("{alice}")).{field}'))

    def nonce():
        return f"hocku:{uuid4()}"

    def invoice(amount, bps):
        id = read_string(call("CreateInvoice", amount, bps, 0, nonce()))
        call("PayInvoice", id, nonce(), signer="bob", send=f"{amount}ugnot")
        return json.loads(read_string(evaluate(f'GetInvoiceJSON("{id}")')))

    def deploy(amount=20 * GNOT, minimum=20 * GNOT, deadline=999_999_999, expected=None):
        return call("DeployReserve", amount, minimum, deadline, nonce(), expected=expected)

    identity = json.loads(read_string(evaluate("DeploymentIdentityJSON()")))
    custody = identity["address"]
    assert identity["strategyMode"] == "simulation" and identity["strategyId"] == STRATEGY_ID
    assert identity["revision"] == REVISION and identity["asset"] == "ugnot"

    fixture_address = re.search(r"g1[a-z0-9]{38}", evaluate("Address()", FIXTURE))[0]
    assert fixture_address, "fixture address unavailable"
    send(fixture_address, 5 * GNOT)
    assert fixture_balance() == 5 * GNOT and fixture_unallocated() == 5 * GNOT
    print("PASS: simulation identity, funded fixture and zero reserved value")

    paid = invoice(25 * GNOT, 10_000)
    assert paid["payment"]["reserve"] == "25000000" and paid["payment"]["spendable"] == "0"
    assert account(alice) == (25 * GNOT, 0, 0, 0)
    assert balance(custody) == 25 * GNOT
    print("PASS: invoice funded 25 GNOT idle at 100% reserve")

    call("DeployReserve", 1 * GNOT, 1 * GNOT, 999_999_999, nonce(), signer="bob",
         expected="insufficient_idle_balance")
    call("Accrue", "sim-1", 1, package=FIXTURE, signer="bob", expected="fixture_operator_only")
    call("Deposit", alice, 1, 1, package=FIXTURE, signer="bob", expected="unauthorized_adapter_caller")
    call("Deploy", nonce(), package=FORWARDER, expected="unauthorized")
    print("PASS: owner, operator and forwarded-call isolation")

    opening = (account(alice), balance(custody), fixture_state())
    deploy(amount=25 * GNOT + 1, expected="insufficient_idle_balance")
    deploy(minimum=20 * GNOT + 1, expected="invalid_strategy_limits")
    deploy(deadline=1, expected="strategy_deadline_expired")
    assert (account(alice), balance(custody), fixture_state()) == opening
    print("PASS: rejected deployments preserved cash, ledger and fixture state")

    reference = read_string(deploy())
    deploy(expected="active_strategy_position")
    assert reference.startswith("sim-")
    assert alice in evaluate(f'Owner("{reference}")', FIXTURE)
    assert account(alice) == (5 * GNOT, 0, 0, 20 * GNOT)
    assert balance(custody) == 5 * GNOT
    assert fixture_state() == (1, 20 * GNOT)
    assert fixture_balance() == 25 * GNOT and fixture_unallocated() == 5 * GNOT
    assert "(true bool)" in evaluate(f'QuoteStrategy(address("{alice}")).Available')
    assert read_int(evaluate(f'QuoteStrategy(address("{alice}")).NetUgnot')) == 20 * GNOT
    print("PASS: 20 GNOT deployed to the funded adapter, 5 GNOT idle retained")

    call("Accrue", reference, 1 * GNOT, package=FIXTURE)
    assert fixture_state() == (1, 21 * GNOT)
    assert fixture_balance() == 25 * GNOT and fixture_unallocated() == 4 * GNOT
    assert quote_int("NetUgnot") == 21 * GNOT and quote_int("Eligible") == 1 * GNOT
    assert quote_uint("Version") == 1
    print("PASS: 1 GNOT simulation accrual came from the pre-funded fixture")

    call("SweepEarnings", 1 * GNOT, 1 * GNOT, 2, 999_999_999, nonce(), expected="stale_strategy_position")
    received = read_int(call("SweepEarnings", 1 * GNOT, 1 * GNOT, 1, 999_999_999, nonce()))
    assert received == 1 * GNOT
    assert account(alice) == (5 * GNOT, 1 * GNOT, 1 * GNOT, 20 * GNOT)
    assert balance(custody) == 6 * GNOT
    assert fixture_state() == (1, 20 * GNOT)
    assert fixture_balance() == 24 * GNOT and fixture_unallocated() == 4 * GNOT
    assert quote_int("NetUgnot") == 20 * GNOT and quote_int("Eligible") == 0
    assert quote_uint("Version") == 2
    call("SweepEarnings", 1, 1, 1, 999_999_999, nonce(), expected="stale_strategy_position")
    call("SweepEarnings", 1, 1, 2, 999_999_999, nonce(), expected="no_eligible_earnings")
    print("PASS: eligible 1 GNOT moved once; repeat and stale-version claims rejected")

    closing = (account(alice), balance(custody), fixture_state())
    call("ExitStrategy", 20 * GNOT + 1, 2, 999_999_999, nonce(), expected="fixture_payout_below_minimum")
    assert (account(alice), balance(custody), fixture_state()) == closing
    received = read_int(call("ExitStrategy", 0, 2, 999_999_999, nonce()))
    assert received == 20 * GNOT
    assert account(alice) == (25 * GNOT, 1 * GNOT, 1 * GNOT, 0)
    assert balance(custody) == 26 * GNOT
    assert fixture_state() == (1, 0)
    assert fixture_balance() == 4 * GNOT and fixture_unallocated() == 4 * GNOT
    print("PASS: full exit returned 20 GNOT and closed the fixture position")

    call("WithdrawGoal", 1 * GNOT, nonce())
    assert account(alice) == (25 * GNOT, 0, 1 * GNOT, 0)
    assert balance(custody) == 25 * GNOT
    call("WithdrawIdle", 25 * GNOT, nonce())
    assert account(alice) == (0, 0, 1 * GNOT, 0)
    assert balance(custody) == 0
    print("PASS: goal and idle withdrawals paid the exact native balances")

    invoice(25 * GNOT, 10_000)
    reference = read_string(deploy())
    call("Accrue", reference, 2 * GNOT, package=FIXTURE)
    assert quote_int("NetUgnot") == 22 * GNOT and quote_int("Eligible") == 2 * GNOT
    call("MarkLoss", reference, 3 * GNOT, package=FIXTURE)
    assert quote_int("NetUgnot") == 19 * GNOT and quote_int("Eligible") == 0
    assert fixture_state() == (2, 19 * GNOT)
    call("SweepEarnings", 2 * GNOT, 1, quote_uint("Version"), 999_999_999, nonce(),
         expected="no_eligible_earnings")
    received = read_int(call("ExitStrategy", 0, quote_uint("Version"), 999_999_999, nonce()))
    assert received == 19 * GNOT
    assert account(alice) == (24 * GNOT, 0, 1 * GNOT, 0)
    assert balance(custody) == 24 * GNOT
    assert fixture_state() == (2, 0)
    assert fixture_balance() == 5 * GNOT and fixture_unallocated() == 5 * GNOT
    print("PASS: loss position had no eligible claim and exited at 19 GNOT; 1 GNOT net loss reconciled to the fixture")


if __name__ == "__main__":
    run_local(check_yield, __doc__, configure=configure, port=29665)
