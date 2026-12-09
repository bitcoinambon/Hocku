"""Run the P06 browser flow against a signed disposable Gno chain."""

import os
from pathlib import Path
import subprocess

from check_local import run_local
from check_strategy import prepare_configured


def check_browser(key, home, rpc, chain, password):
    subprocess.run(
        ["node", "tests/invoice-browser.mjs"],
        cwd=Path(__file__).resolve().parents[1] / "web",
        env={**os.environ, "INVOICE_LOCAL_RPC": rpc, "INVOICE_LOCAL_CHAIN": chain,
             "INVOICE_LOCAL_GNOKEY": key, "INVOICE_LOCAL_KEY_HOME": str(home),
             "INVOICE_LOCAL_PASSWORD": password},
        check=True,
    )


if __name__ == "__main__":
    os.environ["HOCKU_BROWSER_RESERVE"] = "0"
    run_local(check_browser, __doc__, port=29660)
    os.environ["HOCKU_BROWSER_RESERVE"] = "1"
    run_local(check_browser, __doc__, prepare=prepare_configured, port=29664)
