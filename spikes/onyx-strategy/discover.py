"""Read-only Onyx discovery. Never signs or broadcasts a transaction."""

import base64
import hashlib
import json
from urllib.parse import urlencode
from urllib.request import urlopen

RPC = "https://rpc.onyx.testnets.gno.land"
POSITION = "gno.land/r/gnoswap/position"
POOL = "gno.land/r/gnoswap/pool"
ROUTER = "gno.land/r/gnoswap/router"
WRAPPER = "gno.land/r/gnoland/wugnot"
WGNOT = WRAPPER + ".wugnot"
GNS = "gno.land/r/gnoswap/gns.GNS"
ALE_LEND = "gno.land/r/g1wxpdsh7kt77eg4pm4wc2jx9lm5q5afnx6y053r/ale_lend"


def rpc(route, **parameters):
    url = f"{RPC}/{route}"
    if parameters:
        url += "?" + urlencode(parameters)
    with urlopen(url, timeout=15) as response:
        body = json.load(response)
    if "error" in body:
        raise RuntimeError(body["error"])
    return body["result"]


def read(path, expression):
    query = rpc("abci_query", path=json.dumps(path), data="0x" + expression.encode().hex())
    result = query["response"]["ResponseBase"]
    if result["Error"] is not None:
        raise RuntimeError(f"{expression}: {result['Log'] or result['Error']}")
    return base64.b64decode(result["Data"]).decode()


def eval_gno(expression):
    return read("vm/qeval", expression)


def quote(source, destination, amount):
    args = [source, destination, str(amount), "EXACT_IN", f"{source}:{destination}:3000", "100", "0"]
    return eval_gno(f"{ROUTER}.DrySwapRoute({','.join(map(json.dumps, args))})")


def main():
    status = rpc("status")
    network = status["node_info"]["network"]
    if network != "onyx-1":
        raise RuntimeError(f"Expected onyx-1, got {network}")
    wrapper = read("vm/qfile", WRAPPER + "/wugnot.gno")
    lending = read("vm/qfile", ALE_LEND + "/ale_lend.gno")
    print(json.dumps({
        "network": network,
        "node_build": status.get("build_version"),
        "observed_height": status["sync_info"]["latest_block_height"],
        "observed_block_time": status["sync_info"]["latest_block_time"],
        "rpc_tx_index": status["node_info"]["other"].get("tx_index"),
        "pool_impl": eval_gno(f"{POOL}.GetImplementationPackagePath()"),
        "position_impl": eval_gno(f"{POSITION}.GetImplementationPackagePath()"),
        "router_impl": eval_gno(f"{ROUTER}.GetImplementationPackagePath()"),
        "existing_position_1_pool": eval_gno(f"{POSITION}.GetPositionPoolKey(1)"),
        "existing_position_1_liquidity": eval_gno(f"{POSITION}.GetPositionLiquidity(1)"),
        "quote_1_gns_to_wugnot": quote(GNS, WGNOT, 1_000_000),
        "quote_1_wgnot_to_gns": quote(WGNOT, GNS, 1_000_000),
        "wrapper_source_sha256": hashlib.sha256(wrapper.encode()).hexdigest(),
        "wrapper_entry_points": [
            line.strip() for line in wrapper.splitlines()
            if line.startswith(("func Deposit(", "func Withdraw(")) or "runtime.AssertOriginCall()" in line
        ],
        "ale_lend_pool_stats": eval_gno(f"{ALE_LEND}.PoolStats()"),
        "ale_lend_source_sha256": hashlib.sha256(lending.encode()).hexdigest(),
        "ale_lend_direct_call_guards": [
            line.strip() for line in lending.splitlines()
            if "Supply must be called directly" in line or "Withdraw must be called directly" in line
        ],
    }, indent=2))


if __name__ == "__main__":
    main()
