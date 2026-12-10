"""Verify the internal Hocku Credit invoice-yield lifecycle on a local chain."""

import json
import re
import subprocess
import time
from pathlib import Path
from urllib.request import urlopen
from uuid import uuid4

from check_local import FEE, PACKAGE, run_local


GNOT = 1_000_000
DEADLINE = 999_999_999
STRATEGY_ID = "hocku-credit-v1"


def configure(workspace, addresses):
    identity = workspace / "hocku/invoice_read.gno"
    text = identity.read_text()
    replacements = [
        ('deployedStrategyID     = "unconfigured"', f'deployedStrategyID     = "{STRATEGY_ID}"'),
        ('deployedStrategyMode   = "unconfigured"', 'deployedStrategyMode   = "hocku-credit"'),
        ('deployedCreditOperator = ""', f'deployedCreditOperator = "{addresses["carol"]}"'),
    ]
    for old, new in replacements:
        assert text.count(old) == 1, old
        text = text.replace(old, new)
    identity.write_text(text)


def check_credit(key, home, rpc, chain, password):
    listing = subprocess.check_output([key, "list", "-home", str(home)], text=True)
    owners = {}
    for name in ("alice", "bob", "carol"):
        match = re.search(rf"\b{name}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", listing)
        assert match, listing
        owners[name] = match[1]
    alice, bob, carol = owners["alice"], owners["bob"], owners["carol"]

    def query(route, data=None):
        args = [key, "query", route, "-remote", rpc]
        if data is not None:
            args += ["-data", data]
        return subprocess.check_output(args, text=True, timeout=15)

    def evaluate(expression):
        return query("vm/qeval", f"{PACKAGE}.{expression}")

    def read_string(value):
        matched = re.search(r'\(("(?:[^"\\]|\\.)*") string\)', value)
        assert matched, value
        return json.loads(matched[1])

    def view(expression):
        return json.loads(read_string(evaluate(expression)))

    def run(kind, extra, signer, expected=None):
        command = [key, "maketx", kind, "-home", str(home), "-remote", rpc, "-chainid", chain,
                   "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "30000000", "-simulate", "skip",
                   "-insecure-password-stdin", *extra]
        result = subprocess.run([*command, signer], input=password, text=True,
                                capture_output=True, timeout=30)
        output = result.stdout + result.stderr
        if expected:
            assert result.returncode != 0 and expected in output and "deliver transaction failed" in output, output
        else:
            assert result.returncode == 0, output
        assert re.search(r"TX HASH:\s+\S+", output) and re.search(r"HEIGHT:\s+[1-9]\d*", output), output
        return output

    def call(method, *args, signer="alice", send=0, expected=None):
        extra = ["-pkgpath", PACKAGE, "-func", method]
        for value in args:
            extra += ["-args", str(value)]
        if send:
            extra += ["-send", f"{send}ugnot"]
        return run("call", extra, signer, expected)

    def balance(owner):
        output = query(f"bank/balances/{owner}")
        match = re.search(r"(?<![A-Za-z0-9])(\d+)ugnot\b", output)
        return int(match[1]) if match else 0

    def height():
        with urlopen(rpc + "/status", timeout=5) as response:
            return int(json.load(response)["result"]["sync_info"]["latest_block_height"])

    def wait_height(target):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            if height() >= target:
                return
            time.sleep(0.2)
        raise AssertionError(f"height {target} not reached")

    def nonce():
        return f"hocku:{uuid4()}"

    def account(owner):
        data = view(f'GetAccountJSON(address("{owner}"))')
        return (int(data["idleReserve"]), int(data["goalBalance"]),
                int(data["totalSwept"]), int(data["deployedBasis"]))

    def pool():
        data = view("GetCreditPoolJSON()")
        return {key: int(data[key]) for key in (
            "totalShares", "seniorAssets", "cash", "junior", "receivables",
            "realizedYield", "realizedLoss", "financedTotal", "defaultedTotal",
            "coverageBps", "availableLiquidity")}

    def position(owner):
        data = view(f'GetCreditPositionJSON(address("{owner}"))')
        return {key: int(data[key]) for key in ("shares", "value", "basis", "eligible")}

    def quote(owner=alice):
        data = view(f'QuoteSweepJSON(address("{owner}"))')
        return data

    def invoice(invoice_id):
        return view(f'GetInvoiceJSON("{invoice_id}")')

    def custody():
        return balance(view("DeploymentIdentityJSON()")["address"])

    def cash_liability():
        return sum(account(owner)[0] + account(owner)[1] for owner in (alice, bob, carol))

    def invariant():
        assert custody() == cash_liability() + pool()["cash"], (
            custody(), cash_liability(), pool())

    def create_invoice(amount, bps, expiry_offset=0, signer="alice"):
        expiry = 0 if expiry_offset == 0 else height() + expiry_offset
        return read_string(call("CreateInvoice", amount, bps, expiry, nonce(), signer=signer))

    def deploy(amount, minimum=None):
        return read_string(call("DeployReserve", amount, minimum or amount, DEADLINE, nonce()))

    def finance(invoice_id, bps=9_000, signer="alice", expected=None):
        return call("FinanceInvoice", invoice_id, bps, nonce(), signer=signer, expected=expected)

    def pay(invoice_id, amount, signer="bob", expected=None):
        return call("PayInvoice", invoice_id, nonce(), signer=signer, send=amount, expected=expected)

    def mark_default(invoice_id, signer="bob", expected=None):
        return call("MarkDefault", invoice_id, nonce(), signer=signer, expected=expected)

    identity = view("DeploymentIdentityJSON()")
    assert identity["strategyMode"] == "hocku-credit"
    assert identity["strategyId"] == STRATEGY_ID
    assert identity["creditOperator"] == carol
    assert pool() == {
        "totalShares": 0, "seniorAssets": 0, "cash": 0, "junior": 0, "receivables": 0,
        "realizedYield": 0, "realizedLoss": 0, "financedTotal": 0, "defaultedTotal": 0,
        "coverageBps": 10_000, "availableLiquidity": 0,
    }
    print("PASS: credit identity, operator and empty pool")

    call("SeedIdle", 20 * GNOT, send=20 * GNOT)
    assert account(alice) == (20 * GNOT, 0, 0, 0)
    reference = deploy(20 * GNOT)
    assert reference == f"credit:v1:{alice}"
    assert account(alice) == (0, 0, 0, 20 * GNOT)
    assert pool() == {
        "totalShares": 20 * GNOT, "seniorAssets": 20 * GNOT, "cash": 20 * GNOT, "junior": 0,
        "receivables": 0, "realizedYield": 0, "realizedLoss": 0, "financedTotal": 0,
        "defaultedTotal": 0, "coverageBps": 10_000, "availableLiquidity": 20 * GNOT,
    }
    assert position(alice) == {"shares": 20 * GNOT, "value": 20 * GNOT, "basis": 20 * GNOT, "eligible": 0}
    assert quote()["status"] == "available" and int(quote()["netUgnot"]) == 20 * GNOT
    invariant()
    print("PASS: 20 GNOT idle deposited as 20 pool shares")

    call("DeployReserve", 1, 1, DEADLINE, nonce(), signer="bob", expected="insufficient_idle_balance")
    call("FinanceInvoice", "missing", 9_000, nonce(), expected="invoice_not_found")
    call("DepositJunior", nonce(), send=1, signer=alice, expected="credit_operator_only")
    print("PASS: owner, operator and missing-invoice isolation")

    invoice_id = create_invoice(25 * GNOT, 2_000, expiry_offset=200)
    finance(invoice_id, bps=0, expected="invalid_advance_rate")
    finance(invoice_id, bps=9_500, expected="invalid_advance_rate")
    finance(invoice_id, signer="bob", expected="unauthorized")
    finance(invoice_id)
    financed = invoice(invoice_id)
    assert financed["credit"]["financed"] is True
    assert int(financed["credit"]["advance"]) == 18 * GNOT
    assert int(financed["credit"]["advanceBps"]) == 9_000
    assert pool()["cash"] == 2 * GNOT and pool()["receivables"] == 18 * GNOT
    assert pool()["seniorAssets"] == 20 * GNOT and pool()["availableLiquidity"] == 2 * GNOT
    finance(invoice_id, expected="invoice_financed")
    call("CancelInvoice", invoice_id, nonce(), expected="invoice_financed")
    invariant()
    print("PASS: 20 GNOT spendable share advanced at 9,000 bps; double finance and cancel rejected")

    pay(invoice_id, 25 * GNOT)
    paid = invoice(invoice_id)
    assert paid["status"] == "paid"
    assert paid["payment"]["financed"] is True
    assert int(paid["payment"]["spendable"]) == 0
    assert int(paid["payment"]["reserve"]) == 5 * GNOT
    assert int(paid["payment"]["poolProceeds"]) == 20 * GNOT
    assert account(alice) == (5 * GNOT, 0, 0, 20 * GNOT)
    assert pool()["cash"] == 22 * GNOT and pool()["receivables"] == 0
    assert pool()["realizedYield"] == 2 * GNOT and pool()["seniorAssets"] == 22 * GNOT
    assert position(alice) == {"shares": 20 * GNOT, "value": 22 * GNOT, "basis": 20 * GNOT, "eligible": 2 * GNOT}
    assert quote()["eligible"] == str(2 * GNOT) and quote()["version"] == "1"
    pay(invoice_id, 1, expected="invoice_closed")
    invariant()
    print("PASS: repayment credited 5 reserve to the freelancer and 20 pool proceeds; 2 GNOT realized")

    call("SweepEarnings", 2 * GNOT, 2 * GNOT, 1, DEADLINE, nonce())
    assert account(alice) == (5 * GNOT, 2 * GNOT, 2 * GNOT, 20 * GNOT)
    assert pool()["cash"] == 20 * GNOT and pool()["seniorAssets"] == 20 * GNOT
    assert position(alice)["value"] == 20 * GNOT and position(alice)["eligible"] == 0
    assert quote()["eligible"] == "0" and quote()["version"] == "2"
    call("SweepEarnings", 1, 1, 1, DEADLINE, nonce(), expected="stale_strategy_position")
    call("SweepEarnings", 1, 1, 2, DEADLINE, nonce(), expected="no_eligible_earnings")
    call("SweepEarnings", 1, 1, 2, DEADLINE, nonce(), signer="bob", expected="no_active_position")
    invariant()
    print("PASS: 2 GNOT swept once, basis stayed 20, repeat and stale claims rejected")

    call("ExitStrategy", 0, 2, DEADLINE, nonce())
    assert account(alice) == (25 * GNOT, 2 * GNOT, 2 * GNOT, 0)
    assert pool() == {
        "totalShares": 0, "seniorAssets": 0, "cash": 0, "junior": 0, "receivables": 0,
        "realizedYield": 2 * GNOT, "realizedLoss": 0, "financedTotal": 18 * GNOT,
        "defaultedTotal": 0, "coverageBps": 10_000, "availableLiquidity": 0,
    }
    assert quote()["status"] == "no_position"
    call("WithdrawGoal", 2 * GNOT, nonce())
    call("WithdrawIdle", 25 * GNOT, nonce())
    assert account(alice) == (0, 0, 2 * GNOT, 0)
    invariant()
    assert custody() == 0
    print("PASS: full exit returned 20 to idle, goal and idle withdrawals paid exactly")

    # A new pool demonstrates the liquidity floor before a second cycle.
    call("SeedIdle", 10 * GNOT, send=10 * GNOT)
    deploy(10 * GNOT)
    tight = create_invoice(21 * GNOT // 2, 0, expiry_offset=200)
    finance(tight, expected="credit_liquidity_floor")
    call("CancelInvoice", tight, nonce())
    invariant()
    print("PASS: 10% senior liquidity floor rejected an oversized advance")

    # Junior-funded default: Bob borrows, Carol absorbs the loss, Alice is whole.
    call("DepositJunior", nonce(), signer="carol", send=9 * GNOT)
    assert pool()["junior"] == 9 * GNOT and pool()["availableLiquidity"] == 10 * GNOT
    covered = create_invoice(10 * GNOT, 0, expiry_offset=20, signer="bob")
    finance(covered, signer="bob")
    assert pool()["cash"] == 10 * GNOT and pool()["receivables"] == 9 * GNOT
    call("WithdrawJunior", 1, nonce(), signer="carol", expected="credit_receivables_outstanding")
    mark_default(covered, expected="invoice_not_expired")
    wait_height(int(invoice(covered)["expiryHeight"]))
    mark_default(covered)
    defaulted = invoice(covered)
    assert defaulted["status"] == "defaulted"
    assert int(defaulted["credit"]["defaultedHeight"]) > 0
    assert pool()["junior"] == 0 and pool()["receivables"] == 0
    assert pool()["realizedLoss"] == 9 * GNOT and pool()["seniorAssets"] == 10 * GNOT
    assert position(alice)["value"] == 10 * GNOT and position(alice)["eligible"] == 0
    mark_default(covered, expected="invoice_already_defaulted")
    call("WithdrawJunior", 1, nonce(), signer="carol", expected="insufficient_junior_balance")
    call("SweepEarnings", 1, 1, 3, DEADLINE, nonce(), expected="no_eligible_earnings")
    invariant()
    print("PASS: junior buffer absorbed a 9 GNOT default and kept senior value at 10")

    call("ExitStrategy", 0, 3, DEADLINE, nonce())
    call("WithdrawIdle", 10 * GNOT, nonce())
    assert account(alice) == (0, 0, 2 * GNOT, 0)
    invariant()
    assert custody() == 0
    print("PASS: senior exited the covered default at 10 GNOT")

    # Uncovered default: Alice bears the shortfall and cannot sweep.
    call("SeedIdle", 10 * GNOT, send=10 * GNOT)
    deploy(10 * GNOT)
    uncovered = create_invoice(10 * GNOT, 0, expiry_offset=20, signer="bob")
    finance(uncovered, signer="bob")
    wait_height(int(invoice(uncovered)["expiryHeight"]))
    mark_default(uncovered)
    assert pool()["junior"] == 0 and pool()["receivables"] == 0
    assert pool()["realizedLoss"] == 18 * GNOT and pool()["seniorAssets"] == GNOT
    assert position(alice)["value"] == GNOT and position(alice)["basis"] == 10 * GNOT
    assert position(alice)["eligible"] == 0
    call("SweepEarnings", 1, 1, 4, DEADLINE, nonce(), expected="no_eligible_earnings")
    invariant()
    print("PASS: uncovered default reduced senior NAV to 1 and denied a sweep")

    call("ExitStrategy", 0, 4, DEADLINE, nonce())
    call("WithdrawIdle", GNOT, nonce())
    assert account(alice) == (0, 0, 2 * GNOT, 0)
    invariant()
    assert custody() == 0
    print("PASS: loss exit returned the 1 GNOT residual and cleared the position")

    # No-expiry and 100%-reserve invoices cannot be financed.
    no_expiry = read_string(call("CreateInvoice", 10 * GNOT, 0, 0, nonce()))
    finance(no_expiry, expected="invoice_requires_expiry")
    call("CancelInvoice", no_expiry, nonce())
    no_spend = create_invoice(10 * GNOT, 10_000, expiry_offset=200)
    finance(no_spend, expected="nothing_to_finance")
    call("CancelInvoice", no_spend, nonce())
    print("PASS: no-expiry and nothing-to-finance invoices rejected")

    print("PASS: Hocku Credit success, covered default, uncovered loss and liquidity floor reconciled")


if __name__ == "__main__":
    run_local(check_credit, __doc__, configure=configure, signers=("alice", "bob", "carol"), port=29668)
