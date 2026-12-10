"""Verify invoice settlement with committed transactions on a disposable local chain."""

from concurrent.futures import ThreadPoolExecutor
import json
import re
import shutil
import subprocess
import time
from urllib.request import urlopen
from uuid import uuid4

from check_local import FEE, PACKAGE, run_local


TRANSFER_FAULT = "hocku:00000000-0000-4000-8000-000000000001"
WRITE_FAULT = "hocku:00000000-0000-4000-8000-000000000002"


def prepare(workspace, fixtures):
    package = workspace / "hocku"
    shutil.copyfile(fixtures / "invoice.gno.fixture", package / "invoice_fixture.gno")
    source = package / "invoice.gno"
    text = source.read_text()
    # Instrument only the temporary copy. The banker will reject an attempt
    # to spend even one unit beyond the origin envelope.
    transfer = "\t\tsender.SendCoins"
    assert text.count(transfer) == 1
    text = text.replace(transfer, f'\t\tif requestID == "{TRANSFER_FAULT}" {{ spendable = entry.Amount + 1 }}\n{transfer}')
    write = '\trecordOperation(payer, "PayInvoice", id, requestID, height)'
    assert text.count(write) == 1
    source.write_text(text.replace(write, write + f'\n\tif requestID == "{WRITE_FAULT}" {{ panic("injected_receipt_write_failure") }}'))


def check_invoice(key, home, rpc, chain, password):
    def query(route, expression=None):
        args = [key, "query", route, "-remote", rpc]
        if expression is not None:
            args += ["-data", f"{PACKAGE}.{expression}"]
        return subprocess.check_output(args, text=True, timeout=10)

    def read_json(expression):
        result = query("vm/qeval", expression)
        value = re.search(r'\(("(?:[^"\\]|\\.)*") string\)', result)
        assert value, result
        return json.loads(json.loads(value[1]))

    keys = subprocess.check_output([key, "list", "-home", str(home)], text=True)
    owners = {name: re.search(rf"\b{name}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", keys)[1]
              for name in ("alice", "bob", "carol")}
    # gnokey locks its on-disk database. Isolated copies allow the payer
    # processes to submit concurrently rather than racing a filesystem lock.
    signer_homes = {name: shutil.copytree(home, home.parent / f"keys-{name}") for name in owners}
    identity = read_json("DeploymentIdentityJSON()")
    assert (identity["asset"], identity["strategyMode"]) == ("ugnot", "unconfigured")
    custody = identity["address"]

    def cash(address):
        match = re.search(r"(?<![a-zA-Z0-9])(\d+)ugnot\b", query(f"bank/balances/{address}"))
        return int(match[1]) if match else 0

    def account(name):
        value = query("vm/qeval", f'GetAccount(address("{owners[name]}"))')
        result = tuple(int(unit) for unit in re.findall(r"\((-?\d+) int64\)", value))
        assert len(result) == 4, value
        return result

    def invoice(id):
        return read_json(f'GetInvoiceJSON("{id}")')

    def operation(name, nonce):
        return read_json(f'GetOperationHeightJSON(address("{owners[name]}"),"{nonce}")')

    def broadcast(method, *values, signer="alice", send=None):
        command = [
            key, "maketx", "call", "-home", str(signer_homes[signer]), "-remote", rpc, "-chainid", chain,
            "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "25000000", "-simulate", "skip",
            "-insecure-password-stdin", "-pkgpath", PACKAGE, "-func", method,
        ]
        for value in values:
            command += ["-args", str(value)]
        if send is not None:
            command += ["-send", send]
        result = subprocess.run([*command, signer], input=password, text=True,
                                capture_output=True, timeout=25)
        return result.returncode, result.stdout + result.stderr

    def committed(result, error=None):
        code, text = result
        if error:
            assert code != 0 and error in text and "deliver transaction failed" in text, text
        else:
            assert code == 0, text
        height = re.search(r"HEIGHT:\s+([1-9]\d*)", text)
        assert height and re.search(r"TX HASH:\s+\S+", text), text
        return int(height[1])

    def nonce():
        return f"hocku:{uuid4()}"

    def create(amount=100_000_000, bps=2_000, expiry=0, *, signer="alice", request=None):
        request = request or nonce()
        result = broadcast("CreateInvoice", amount, bps, expiry, request, signer=signer)
        height = committed(result)
        id = re.search(r'\("([a-f0-9]{64})" string\)', result[1])[1]
        assert operation(signer, request) == str(height)
        return id

    def pay(id, amount=100_000_000, *, request=None, signer="bob"):
        return broadcast("PayInvoice", id, request or nonce(), signer=signer, send=f"{amount}ugnot")

    def rpc_result(route):
        with urlopen(rpc + "/" + route, timeout=5) as response:
            return json.load(response)["result"]

    def height():
        return int(rpc_result("status")["sync_info"]["latest_block_height"])

    def wait_for_block(target):
        until = time.monotonic() + 25
        while time.monotonic() < until:
            if height() >= target:
                return
            time.sleep(0.05)
        raise RuntimeError(f"Local chain did not reach {target}")

    id = create()
    duplicate_values = create()
    other_owner = create(signer="carol")
    assert len({id, duplicate_values, other_owner}) == 3
    open_view = invoice(id)
    assert set(open_view) == {"id", "payee", "asset", "amount", "reserveBps", "createdHeight", "expiryHeight", "status", "payment", "credit"}
    assert open_view["credit"] == {
        "financed": False, "advance": "0", "advanceBps": 0, "financedHeight": "0", "defaultedHeight": "0"}
    assert (open_view["payee"], open_view["amount"], open_view["reserveBps"], open_view["status"]) == (
        owners["alice"], "100000000", 2000, "open")
    assert invoice("missing") is None
    page = query("vm/qeval", f'ListInvoiceIDs(address("{owners["alice"]}"),0,2)')
    assert re.findall(r"[a-f0-9]{64}", page) == [id, duplicate_values], page
    page = query("vm/qeval", f'ListInvoiceIDs(address("{owners["alice"]}"),1,1)')
    assert re.findall(r"[a-f0-9]{64}", page) == [duplicate_values], page
    committed(broadcast("CancelInvoice", duplicate_values, nonce(), signer="bob"), "unauthorized")
    committed(broadcast("CancelInvoice", duplicate_values, nonce()))
    committed(pay(duplicate_values), "invoice_closed")
    assert invoice(duplicate_values)["status"] == "canceled"
    print("Lifecycle: unique IDs, owner-filtered pagination, public fields, nonowner denial, cancel then pay")

    stable = (cash(custody), cash(owners["alice"]), account("alice"))
    for amount, marker in [(99_999_999, "amount_mismatch"), (100_000_001, "amount_mismatch")]:
        rejected_id = create()
        before = (cash(custody), cash(owners["alice"]), account("alice"))
        committed(pay(rejected_id, amount), marker)
        assert invoice(rejected_id)["status"] == "open"
        assert (cash(custody), cash(owners["alice"]), account("alice")) == before
    wrong_coin = broadcast("MintInvoiceTestCoin", signer="bob")
    committed(wrong_coin)
    denom = re.search(r'\("([^"]+:testcoin)" string\)', wrong_coin[1])[1]
    wrong_id = create()
    committed(broadcast("PayInvoice", wrong_id, nonce(), signer="bob", send=f"100000000{denom}"), "wrong_denomination")
    repeated = broadcast("PayInvoice", wrong_id, nonce(), signer="bob", send="50000000ugnot,50000000ugnot")
    assert repeated[0] != 0 and "duplicate" in repeated[1].lower(), repeated
    assert invoice(wrong_id)["status"] == "open"

    for request, marker in [(TRANSFER_FAULT, 'limit "100000000ugnot" exceeded'), (WRITE_FAULT, "injected_receipt_write_failure")]:
        fault_id = create()
        before = (cash(custody), cash(owners["alice"]), account("alice"))
        payer_before = cash(owners["bob"])
        committed(pay(fault_id, request=request), marker)
        assert (cash(custody), cash(owners["alice"]), account("alice")) == before
        assert cash(owners["bob"]) == payer_before - FEE
        assert invoice(fault_id)["status"] == "open" and operation("bob", request) is None
    assert cash(custody) == stable[0] and account("alice") == stable[2]
    print("Failures: underpay, overpay, wrong denomination, duplicate-envelope rejection, transfer rollback, receipt-write rollback")

    same_request = nonce()
    create(signer="carol", request=same_request)
    wallet_before = cash(owners["alice"])
    realm_before = cash(custody)
    payer_before = cash(owners["bob"])
    receipt = pay(id, request=same_request)
    paid_height = committed(receipt)
    cost = re.search(r"TOTAL TX COST:\s+(-?\d+)ugnot", receipt[1])
    assert payer_before - cash(owners["bob"]) == 100_000_000 + (int(cost[1]) if cost else FEE)
    assert cash(owners["alice"]) - wallet_before == 80_000_000
    assert cash(custody) - realm_before == 20_000_000
    assert account("alice") == (20_000_000, 0, 0, 0)
    paid = invoice(id)
    assert all(paid[key] == open_view[key] for key in open_view if key not in {"status", "payment"})
    assert paid["status"] == "paid" and paid["payment"] == {
        "height": str(paid_height), "spendable": "80000000", "reserve": "20000000",
        "financed": False, "advance": "0", "poolProceeds": "0"}
    assert operation("bob", same_request) == str(paid_height) and operation("alice", same_request) is None
    assert operation("carol", same_request) != str(paid_height)
    block_results = rpc_result(f"block_results?height={paid_height}")
    events = [event for delivery in block_results["results"]["deliver_tx"]
              for event in delivery["ResponseBase"]["Events"] or [] if event.get("type") == "HockuOperation"]
    assert len(events) == 1 and events[0]["pkg_path"] == PACKAGE
    assert {pair["key"]: pair["value"] for pair in events[0]["attrs"]} == {
        "request_id": same_request, "caller": owners["bob"], "method": "PayInvoice", "resource_id": id,
    }
    committed(broadcast("CancelInvoice", id, nonce()), "invoice_closed")
    committed(pay(id), "invoice_closed")
    unused = create()
    committed(pay(unused, request=same_request), "request_already_committed")
    assert invoice(unused)["status"] == "open"
    print(f"Settlement at height {paid_height}: exact 80000000 wallet, 20000000 idle; receipt and RPC event match")

    race_id = create(amount=7, bps=2_000)
    payee_before = cash(owners["alice"])
    realm_before = cash(custody)
    with ThreadPoolExecutor(max_workers=2) as pool:
        contenders = [pool.submit(pay, race_id, 7, signer=name) for name in ("bob", "carol")]
        outcomes = [contender.result() for contender in contenders]
    assert sorted(code == 0 for code, _ in outcomes) == [False, True], outcomes
    for result in outcomes:
        committed(result, None if result[0] == 0 else "invoice_closed")
    assert cash(owners["alice"]) - payee_before == 6 and cash(custody) - realm_before == 1
    assert invoice(race_id)["payment"]["reserve"] == "1"
    print("Competition: one of two concurrently submitted payments won; 7ugnot split into 6 and 1")

    for bps in (0, 10_000):
        tiny = create(amount=1, bps=bps)
        before = (cash(custody), cash(owners["alice"]))
        committed(pay(tiny, 1))
        assert (cash(custody) - before[0], cash(owners["alice"]) - before[1]) == (
            int(bps == 10_000), int(bps == 0))

    # Send just after the preceding block. Check the actual committed height,
    # not the height observed by the submitting client.
    for offset in (-1, 0):
        expiry = height() + 6
        expiring = create(amount=1, expiry=expiry)
        target = expiry + offset
        wait_for_block(target - 1)
        result = pay(expiring, 1)
        actual = committed(result, "invoice_expired" if offset == 0 else None)
        assert actual == target, (actual, target, result)
        assert invoice(expiring)["status"] == ("expired" if offset == 0 else "paid")
        if offset == 0:
            committed(broadcast("CancelInvoice", expiring, nonce()), "invoice_expired")
        print(f"Expiry boundary: committed at {actual}, expiry {expiry}")
    assert cash(custody) == 20_000_002
    assert account("alice") == (20_000_002, 0, 0, 0)
    print("PASS: invoice lifecycle, atomic settlement, exact expiry, replay and competing payments")


if __name__ == "__main__":
    run_local(check_invoice, __doc__, prepare=prepare, signers=("alice", "bob", "carol"), port=29659)
