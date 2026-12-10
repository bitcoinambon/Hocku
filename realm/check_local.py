"""Exercise Hocku custody and rollback with signed transactions on localhost."""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
import time
from urllib.request import urlopen


PACKAGE = "gno.land/r/demo/hocku"
FORWARDER = PACKAGE + "_accounting_forward"
FEE = 100_000


def check_custody(key, home, rpc, chain, password):
    def query(route, data=None):
        command = [key, "query", route, "-remote", rpc]
        if data is not None:
            command += ["-data", data]
        return subprocess.check_output(command, text=True, timeout=10)

    def balance(owner):
        match = re.search(r"(\d+)ugnot", query(f"bank/balances/{owner}"))
        return int(match[1]) if match else 0

    def tx(kind, extra, signer, rejected=None):
        result = subprocess.run([
            key, "maketx", kind, "-home", str(home), "-remote", rpc, "-chainid", chain,
            "-gas-fee", f"{FEE}ugnot", "-gas-wanted", "15000000", "-simulate", "skip",
            "-insecure-password-stdin", *extra, signer,
        ], input=password, text=True, capture_output=True, timeout=20)
        response = result.stdout + result.stderr
        expected = (result.returncode == 0 if rejected is None else
                    result.returncode != 0 and rejected in response and "deliver transaction failed" in response)
        if not expected or not re.search(r"TX HASH:\s+\S+", response):
            raise AssertionError(response)
        return response

    def call(function, signer="alice", *, amount=None, send=None, package=PACKAGE, rejected=None):
        extra = ["-pkgpath", package, "-func", function]
        if amount is not None:
            extra += ["-args", str(amount)]
        if send is not None:
            extra += ["-send", f"{send}ugnot"]
        return tx("call", extra, signer, rejected)

    addresses = {}
    listed = subprocess.check_output([key, "list", "-home", str(home)], text=True)
    for signer in ("alice", "bob"):
        match = re.search(rf"\b{signer}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", listed)
        assert match, listed
        addresses[signer] = match[1]
    selected_owner = re.search(r"g1[a-z0-9]{38}", query(
        "vm/qeval", f'{PACKAGE}.GetAccount(address("{addresses["alice"]}")).Owner',
    ))
    assert selected_owner and selected_owner[0] == addresses["alice"]

    # The account's first field is its owner; balances are emitted as typed
    # integers so the test can compare exact units without parsing UI text.
    def account(signer):
        result = query("vm/qeval", f'{PACKAGE}.GetAccount(address("{addresses[signer]}"))')
        assert addresses[signer] in result, result
        values = tuple(int(value) for value in re.findall(r"\((-?\d+) int64\)", result))
        assert len(values) == 4, result
        return values

    def custody_address():
        result = query("vm/qeval", f"{PACKAGE}.TestCustodyAddress()")
        match = re.search(r"g1[a-z0-9]{38}", result)
        assert match, result
        return match[0]

    custody = custody_address()

    def snapshot():
        marker = query("vm/qrender", PACKAGE + ":").partition("data: ")[2].strip()
        a, b = account("alice"), account("bob")
        cash = balance(custody)
        liabilities = a[0] + a[1] + b[0] + b[1]
        assert marker.split(",")[1] == str(liabilities), (marker, liabilities)
        assert liabilities <= cash
        return a, b, cash, marker

    assert snapshot() == ((0, 0, 0, 0), (0, 0, 0, 0), 0, "0,0")
    call("SeedIdle", amount=20_000_000, send=20_000_000)
    call("SeedGoal", "bob", amount=3_000_000, send=3_000_000)
    call("SetTestPosition")
    opening = ((20_000_000, 0, 0, 4_000_000), (0, 3_000_000, 3_000_000, 0), 23_000_000, "0,23000000")
    assert snapshot() == opening
    print("Seeded accounts and position: ", opening)

    for function, signer, amount, send, package, reason in [
        ("TakeIdle", "bob", 1, None, PACKAGE, "insufficient_idle_balance"),
        ("TakeIdle", "alice", 1, None, FORWARDER, "unauthorized"),
        ("SeedIdle", "bob", 1, 1, FORWARDER, "invalid non-origin call"),
        ("TakeIdle", "alice", 1, 1, PACKAGE, "unexpected_attached_funds"),
        ("SeedIdle", "bob", 2, 1, PACKAGE, "amount_mismatch"),
        ("TakeGoal", "bob", 3_000_001, None, PACKAGE, "insufficient_goal_balance"),
        ("FailLiability", "alice", None, None, PACKAGE, "insolvent_cash_ledger"),
        ("FailTransfer", "alice", None, None, PACKAGE, "insufficient"),
        ("FailAfterTransfer", "alice", 5_000_000, None, PACKAGE, "injected_after_transfer"),
    ]:
        wallet_before = balance(addresses[signer])
        receipt = call(function, signer, amount=amount, send=send, package=package, rejected=reason)
        assert snapshot() == opening
        assert wallet_before - balance(addresses[signer]) == FEE, receipt
        print(f"Committed rejection {signer}/{function}: {reason}; snapshot unchanged")

    tx("send", ["-to", custody, "-send", "1000000ugnot"], "bob")
    assert snapshot() == (*opening[:2], 24_000_000, opening[3])
    print("Unsolicited 1000000ugnot: cash 24000000, liabilities 23000000")
    for function, signer, amount in [("TakeIdle", "alice", 5_000_000), ("TakeGoal", "bob", 3_000_000)]:
        wallet_before = balance(addresses[signer])
        receipt = call(function, signer, amount=amount)
        cost = re.search(r"TOTAL TX COST:\s+(-?\d+)ugnot", receipt)
        assert balance(addresses[signer]) - wallet_before == amount - (int(cost[1]) if cost else FEE)
    closing = ((15_000_000, 0, 0, 4_000_000), (0, 0, 3_000_000, 0), 16_000_000, "2,15000000")
    assert snapshot() == closing
    print("Final accounts, cash and marker/liabilities: ", closing)
    print("PASS: exact funds, owner isolation, committed rollback, solvency and owner payouts")


def run_local(check, description, *, prepare=None, configure=None, signers=("alice", "bob"), port=29658):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--gnokey", required=True)
    parser.add_argument("--gnodev", required=True)
    parser.add_argument("--gno-root", required=True)
    parser.add_argument("--port", type=int, default=port)
    args = parser.parse_args()
    key = str(Path(args.gnokey).resolve())
    gno_root = str(Path(args.gno_root).resolve())
    realm = Path(__file__).resolve().parent
    rpc = f"http://127.0.0.1:{args.port}"
    password = secrets.token_hex(24) + "\n"
    with tempfile.TemporaryDirectory(prefix="hocku-realm-") as directory, tempfile.TemporaryFile() as log:
        workspace = Path(directory)
        home = workspace / "keys"
        home.mkdir()
        (workspace / "gnowork.toml").touch()
        shutil.copytree(realm / "hocku", workspace / "hocku", ignore=shutil.ignore_patterns("*_test.gno"))
        shutil.copyfile(realm / "testdata/custody.gno.fixture", workspace / "hocku/custody_fixture.gno")
        forwarder = workspace / "forwarder"
        forwarder.mkdir()
        (forwarder / "gnomod.toml").write_text(f'module = "{FORWARDER}"\ngno = "0.9"\n')
        shutil.copyfile(realm / "testdata/forward.gno.fixture", forwarder / "forward.gno")
        if prepare:
            prepare(workspace, realm / "testdata")
        for signer in signers:
            subprocess.run([
                key, "add", "-home", str(home), "-nobackup", "-insecure-password-stdin", signer,
            ], input=password * 2, text=True, capture_output=True, check=True, timeout=10)
        if configure:
            listing = subprocess.check_output([key, "list", "-home", str(home)], text=True)
            addresses = {}
            for signer in signers:
                match = re.search(rf"\b{signer}\b[^\n]*\b(g1[a-z0-9]{{38}})\b", listing)
                assert match, listing
                addresses[signer] = match[1]
            configure(workspace, addresses)
        node = subprocess.Popen([
            str(Path(args.gnodev).resolve()), "local", "-root", gno_root, "-home", str(home),
            "-node-rpc-listener", f"127.0.0.1:{args.port}", "-no-examples", "-no-web",
            "-no-watch", "-unsafe-api=false", "-empty-blocks", "-paths", PACKAGE + "," + FORWARDER,
        ], cwd=workspace, env={**os.environ, "GNOROOT": gno_root}, stdout=log, stderr=log)
        try:
            deadline = time.monotonic() + 60
            while time.monotonic() < deadline and node.poll() is None:
                try:
                    with urlopen(rpc + "/status", timeout=0.5) as response:
                        status = json.load(response)["result"]
                        if int(status["sync_info"]["latest_block_height"]) > 0:
                            break
                except OSError:
                    pass
                time.sleep(0.2)
            else:
                raise RuntimeError("Local gnodev did not become ready")
            check(key, home, rpc, status["node_info"]["network"], password)
        except Exception:
            log.seek(0)
            for line in log.read().decode(errors="replace").splitlines():
                if not any(marker in line for marker in (
                    "mnemonic=", "type=TX_RESULT", "http: proxy error: dial tcp 127.0.0.1:",
                )):
                    print(line)
            raise
        finally:
            node.terminate()
            node.wait(timeout=10)


if __name__ == "__main__":
    run_local(check_custody, __doc__)
