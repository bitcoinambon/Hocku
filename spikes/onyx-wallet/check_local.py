"""Exercise two throwaway signers against a local gnodev instance."""

import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gnokey", required=True)
    parser.add_argument("--gnodev", required=True)
    parser.add_argument("--gno-root", required=True)
    parser.add_argument("--port", type=int, default=29657)
    args = parser.parse_args()
    key = str(Path(args.gnokey).resolve())
    gno_root = str(Path(args.gno_root).resolve())
    workspace = Path(__file__).resolve().parent
    remote = f"http://127.0.0.1:{args.port}"
    receiver = "gno.land/r/demo/hocku_probe"
    forwarder = receiver + "_forward"
    password = secrets.token_hex(24) + "\n"
    fee = 100_000

    with tempfile.TemporaryDirectory(prefix="hocku-p01-wallet-") as home:
        for name in ("alice", "bob"):
            subprocess.run(
                [key, "add", "-home", home, "-nobackup", "-insecure-password-stdin", name],
                input=password * 2, text=True, capture_output=True, check=True,
            )
        with tempfile.TemporaryFile(mode="w+") as log:
            node = subprocess.Popen([
                str(Path(args.gnodev).resolve()), "local", "-root", gno_root,
                "-home", home, "-node-rpc-listener", f"127.0.0.1:{args.port}",
                "-no-examples", "-no-web", "-no-watch", "-unsafe-api=false",
                "-empty-blocks",
                "-paths", receiver + "," + forwarder,
            ], cwd=workspace, env={**os.environ, "GNOROOT": gno_root}, stdout=log, stderr=log)
            try:
                deadline = time.monotonic() + 20
                while time.monotonic() < deadline and node.poll() is None:
                    try:
                        with urlopen(remote + "/status", timeout=0.5) as reply:
                            status = json.load(reply)["result"]
                            if int(status["sync_info"]["latest_block_height"]) > 0:
                                chain = status["node_info"]["network"]
                                break
                    except OSError:
                        pass
                    time.sleep(0.2)
                else:
                    raise RuntimeError("Local gnodev did not become ready")

                def call(package, function, signer="alice", send="", failure=None):
                    result = subprocess.run([
                        key, "maketx", "call", "-home", home, "-remote", remote,
                        "-chainid", chain, "-pkgpath", package, "-func", function,
                        "-gas-fee", f"{fee}ugnot", "-gas-wanted", "10000000",
                        "-insecure-password-stdin", "-send", send, signer,
                    ], input=password, text=True, capture_output=True, timeout=15)
                    if failure:
                        if result.returncode == 0 or failure not in result.stderr:
                            raise AssertionError(f"Expected {failure}: {result.stdout}{result.stderr}")
                        print(f"{signer} {function}: rejected ({failure})")
                    else:
                        if result.returncode:
                            raise RuntimeError(result.stdout + result.stderr)
                        print(f"{signer} {function}: committed\n{result.stdout.strip()}")
                    return result.stdout

                def query(route, data=None):
                    command = [key, "query", route, "-remote", remote]
                    if data is not None:
                        command += ["-data", data]
                    return subprocess.check_output(command, text=True, timeout=10)

                def balance(address):
                    raw = query(f"bank/balances/{address}")
                    match = re.search(r"(\d+)ugnot", raw)
                    return int(match[1]) if match else 0

                def total_cost(receipt):
                    match = re.search(r"TOTAL TX COST:\s+(-?\d+)ugnot", receipt)
                    return int(match[1]) if match else fee

                direct = call(receiver, "Observe")
                match = re.search(r"caller=(g1\w+).*origin=(g1\w+).*direct=true receiver=(g1\w+)", direct)
                assert match, direct
                alice, origin, receiver_address = match.groups()
                assert alice == origin
                indirect = call(forwarder, "Observe")
                match = re.search(r"caller=(g1\w+).*path=.*hocku_probe_forward.*origin=(g1\w+).*direct=false", indirect)
                assert match and match[1] != alice and match[2] == alice, indirect
                opening_cash = balance(receiver_address)
                call(receiver, "Fund", send="999ugnot", failure="expected exactly 1000ugnot")
                assert balance(receiver_address) == opening_cash
                alice_before = balance(alice)
                funding = call(receiver, "Fund", send="1000ugnot")
                assert balance(receiver_address) - opening_cash == 1_000
                assert alice_before - balance(alice) == 1_000 + total_cost(funding)
                call(receiver, "Touch", signer="bob", failure="direct owner call required")
                call(forwarder, "Touch", failure="direct owner call required")
                call(receiver, "Touch")
                assert f"owner={alice} touches=1" in query("vm/qrender", receiver + ":")
                before_refund = balance(alice)
                refund = call(receiver, "Refund")
                assert before_refund + 1_000 - total_cost(refund) == balance(alice)
                assert balance(receiver_address) == opening_cash
                assert "owner= touches=1" in query("vm/qrender", receiver + ":")
                print("PASS: caller identity, exact native deposit, gas/storage fee separation, owner isolation and refund")
            finally:
                node.terminate()
                node.wait(timeout=10)
                if sys.exc_info()[0] is not None:
                    log.seek(0)
                    for line in log:
                        if "mnemonic=" not in line and "type=TX_RESULT" not in line:
                            print(line, end="", file=sys.stderr)


if __name__ == "__main__":
    main()
