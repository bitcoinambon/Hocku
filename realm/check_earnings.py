"""Exercise P08 public operations with signed transactions on a disposable chain."""

import json
import re
import subprocess
from uuid import uuid4

from check_local import FEE, FORWARDER, PACKAGE, run_local
from check_strategy import ADAPTER, prepare_configured


GNOT = 1_000_000
DEADLINE = 999_999_999
TRANSFER_FAULT = "hocku:00000000-0000-4000-8000-000000000008"


def prepare(workspace, fixtures):
    prepare_configured(workspace, fixtures)
    withdrawal = workspace / "hocku/withdrawal.gno"
    source = withdrawal.read_text()
    line = "\twithdrawCash(cur, ledger, amount)"
    assert source.count(line) == 1
    withdrawal.write_text(source.replace(line, line +
        f'\n\tif requestID == "{TRANSFER_FAULT}" {{ sendNative(cur, owner, addAmount(nativeCash(cur), 1)) }}'))
    with (workspace / "forwarder/forward.gno").open("a") as forwarder:
        forwarder.write("""
func Sweep(cur realm, request string) int64 {
    return hocku.SweepEarnings(cross(cur), 1000000, 1000000, 1, 999999999, request)
}
""")


def check_earnings(key, home, rpc, chain, password):
    def cli(*args):
        return subprocess.check_output([key, *args], text=True, timeout=15)

    listed = cli("list", "-home", str(home))
    alice, bob = [re.search(rf"\b{name}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", listed)[1]
                  for name in ("alice", "bob")]

    def query(expression, package=PACKAGE):
        return cli("query", "vm/qeval", "-remote", rpc, "-data", f"{package}.{expression}")

    def string_value(output):
        match = re.search(r'\(("(?:[^"\\]|\\.)*") string\)', output)
        assert match, output
        return json.loads(match[1])

    def view(expression):
        return json.loads(string_value(query(expression)))

    custody = view("DeploymentIdentityJSON()")["address"]
    adapter = re.search(r"g1[a-z0-9]{38}", query("Address()", ADAPTER))[0]

    def balance(owner):
        output = cli("query", f"bank/balances/{owner}", "-remote", rpc)
        match = re.search(r"(?<![A-Za-z0-9])(\d+)ugnot\b", output)
        return int(match[1]) if match else 0

    def nonce():
        return f"hocku:{uuid4()}"

    def call(method, *args, signer="alice", send=0, package=PACKAGE, expected=None):
        command = [key, "maketx", "call", "-home", str(home), "-remote", rpc, "-chainid", chain,
                   "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "30000000", "-simulate", "skip",
                   "-insecure-password-stdin", "-pkgpath", package, "-func", method]
        if send:
            command += ["-send", f"{send}ugnot"]
        for value in args:
            command += ["-args", str(value)]
        result = subprocess.run([*command, signer], input=password, text=True, capture_output=True, timeout=25)
        receipt = result.stdout + result.stderr
        if expected:
            assert result.returncode and expected in receipt and "deliver transaction failed" in receipt, receipt
        else:
            assert result.returncode == 0, receipt
        assert re.search(r"HEIGHT:\s+[1-9]\d*", receipt) and re.search(r"TX HASH:\s+\S+", receipt), receipt
        return receipt

    def ledger(owner=alice):
        data = view(f'GetAccountJSON(address("{owner}"))')
        assert data["asset"] == "ugnot" and data["owner"] == owner
        return tuple(int(data[key]) for key in ("idleReserve", "goalBalance", "totalSwept", "deployedBasis"))

    def quote(owner=alice):
        data = view(f'QuoteSweepJSON(address("{owner}"))')
        assert data["asset"] == "ugnot" and int(data["height"]) > 0
        return data

    def snapshot():
        valuation = quote()
        del valuation["height"]
        accounts = (ledger(), ledger(bob))
        cash = balance(custody)
        assert sum(row[0] + row[1] for row in accounts) <= cash
        return accounts, valuation, cash, balance(adapter), string_value(query("State()", ADAPTER))

    def control(value):
        call("SetControl", value, package=ADAPTER)

    def set_value(reference, value, funding=0):
        call("SetTestValue", reference, value, send=funding, package=ADAPTER)

    def locate(owner, request):
        return view(f'GetOperationHeightJSON(address("{owner}"),"{request}")')

    def fail(method, *args, reason, request=None, signer="alice"):
        request = request or nonce()
        before = snapshot()
        wallet = alice if signer == "alice" else bob
        wallet_before = balance(wallet)
        call(method, *args, request, signer=signer, expected=reason)
        assert snapshot() == before and locate(wallet, request) is None
        assert wallet_before - balance(wallet) == FEE

    empty = quote()
    assert empty["status"] == "no_position" and empty["netUgnot"] is None and empty["eligible"] is None
    id = string_value(call("CreateInvoice", 22 * GNOT, 10_000, 0, nonce()))
    call("PayInvoice", id, nonce(), signer="bob", send=22 * GNOT)
    reference = string_value(call("DeployReserve", 22 * GNOT, 20 * GNOT, DEADLINE, nonce()))
    assert ledger() == (2 * GNOT, 0, 0, 20 * GNOT)
    call("WithdrawIdle", 2 * GNOT, nonce())
    assert ledger() == (0, 0, 0, 20 * GNOT) and balance(adapter) == 20 * GNOT

    assert quote()["eligible"] == "0"
    set_value(reference, 18 * GNOT)
    assert (quote()["netUgnot"], quote()["eligible"]) == ("18000000", "0")
    fail("SweepEarnings", GNOT, GNOT, 1, DEADLINE, reason="no_eligible_earnings")
    set_value(reference, 21 * GNOT, 3 * GNOT)
    assert (quote()["basis"], quote()["netUgnot"], quote()["eligible"], quote()["version"]) == (
        "20000000", "21000000", "1000000", "1")
    control("quote_off")
    missing = quote()
    assert missing["status"] == "unavailable" and missing["netUgnot"] is None and missing["eligible"] is None
    fail("SweepEarnings", GNOT, GNOT, 1, DEADLINE, reason="strategy_quote_unavailable")
    control("")
    print("PASS: 20/20 → zero, 20/18 → zero, 20/21 → 1 GNOT; missing valuation is not zero")

    fail("SweepEarnings", GNOT, GNOT, 1, DEADLINE, reason="no_active_position", signer="bob")
    call("Sweep", nonce(), package=FORWARDER, expected="unauthorized")
    fail("SweepEarnings", GNOT, GNOT, 1, 1, reason="strategy_deadline_expired")
    fail("SweepEarnings", 2 * GNOT, GNOT + 1, 1, DEADLINE, reason="strategy_payout_below_minimum")
    for mode, maximum, minimum, reason in [
        ("redeem_low", GNOT, GNOT, "strategy_payout_below_minimum"),
        ("redeem_excess", 500_000, 0, "invalid_strategy_payout"),
        ("redeem_excess", 2 * GNOT, 0, "invalid_strategy_payout"),
        ("redeem_bad_amount", GNOT, 0, "invalid_strategy_redemption"),
        ("floor_loss", GNOT, GNOT, "strategy_principal_floor_violation"),
    ]:
        control(mode)
        fail("SweepEarnings", maximum, minimum, 1, DEADLINE, reason=reason)
    control("")
    first = nonce()
    receipt = call("SweepEarnings", 2 * GNOT, GNOT, 1, DEADLINE, first)
    assert "EarningsSwept" in receipt and locate(alice, first) is not None
    assert ledger() == (0, GNOT, GNOT, 20 * GNOT) and balance(custody) == GNOT
    assert (quote()["netUgnot"], quote()["eligible"], quote()["version"]) == ("20000000", "0", "2")
    fail("SweepEarnings", GNOT, 0, 1, DEADLINE, reason="stale_strategy_position")
    fail("SweepEarnings", GNOT, 0, 2, DEADLINE, reason="no_eligible_earnings")
    before = snapshot()
    original_height = locate(alice, first)
    call("SweepEarnings", GNOT, 0, 2, DEADLINE, first, expected="request_already_committed")
    assert snapshot() == before and locate(alice, first) == original_height
    set_value(reference, 20 * GNOT + 500_000, 500_000)
    assert quote()["eligible"] == "500000" and ledger()[2] == GNOT
    print("PASS: actual 1 GNOT goal credit, 20 GNOT floor, version increment; bad payouts and repeats rolled back")

    set_value(reference, 18 * GNOT)
    fail("ExitStrategy", 19 * GNOT, 2, DEADLINE, reason="strategy_payout_below_minimum")
    exit_id = nonce()
    assert "StrategyExited" in call("ExitStrategy", 18 * GNOT, 2, DEADLINE, exit_id)
    assert locate(alice, exit_id) is not None and ledger() == (18 * GNOT, GNOT, GNOT, 0)
    assert balance(adapter) == 0 and quote()["status"] == "no_position"
    control("wrong_revision")
    fail("WithdrawGoal", 0, reason="invalid_amount")
    fail("WithdrawGoal", GNOT + 1, reason="insufficient_goal_balance")
    fail("WithdrawIdle", 18 * GNOT + 1, reason="insufficient_idle_balance")
    fail("WithdrawGoal", 1, reason="insufficient_goal_balance", signer="bob")
    fail("WithdrawIdle", 1, reason="insufficient", request=TRANSFER_FAULT)

    def withdraw(method, amount, event):
        before = balance(alice)
        request = nonce()
        receipt = call(method, amount, request)
        match = re.search(r"TOTAL TX COST:\s+(-?\d+)ugnot", receipt)
        assert balance(alice) - before == amount - (int(match[1]) if match else FEE)
        assert event in receipt and locate(alice, request) is not None

    withdraw("WithdrawGoal", GNOT, "GoalWithdrawn")
    assert ledger() == (18 * GNOT, 0, GNOT, 0)
    withdraw("WithdrawIdle", 18 * GNOT, "IdleWithdrawn")
    assert ledger() == (0, 0, GNOT, 0) and balance(custody) == 0
    control("")
    id = string_value(call("CreateInvoice", 3 * GNOT, 10_000, 0, nonce()))
    call("PayInvoice", id, nonce(), signer="bob", send=3 * GNOT)
    new_reference = string_value(call("DeployReserve", 3 * GNOT, GNOT, DEADLINE, nonce()))
    assert new_reference != reference and quote()["version"] == "3" and ledger()[3] == GNOT
    fail("ExitStrategy", 0, 2, DEADLINE, reason="stale_strategy_position")
    fail("SweepEarnings", 1, 0, 2, DEADLINE, reason="stale_strategy_position")
    print("PASS: 18 GNOT loss exit, independent owner withdrawals while adapter invalid, failed transfer rollback and new version")


if __name__ == "__main__":
    run_local(check_earnings, __doc__, prepare=prepare, port=29663)
