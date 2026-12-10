"""Prepare the reviewed internal Hocku Credit realm as an unsigned AddPackage request.

Nothing is broadcast. The output package has no external adapter and no
fixture dependency: the strategy is the realm's own share-based credit pool.
"""

import argparse
import json
from pathlib import Path
import re
import subprocess


ADDRESS = r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}"
STRATEGY_ID = "hocku-credit-v1"
STRATEGY_MODE = "hocku-credit"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True, help="Reviewed Git commit or tag")
    parser.add_argument("--deployer", required=True, help="Public Onyx wallet address")
    parser.add_argument("--operator", help="Junior-capital operator (default: deployer)")
    parser.add_argument("--output", required=True, type=Path, help="New output directory")
    parser.add_argument("--deposit", default="5000000ugnot",
                        help="Maximum storage deposit for the credit package")
    args = parser.parse_args()
    if not re.fullmatch(ADDRESS, args.deployer):
        parser.error("--deployer must be a Gno account address")
    operator = args.operator or args.deployer
    if not re.fullmatch(ADDRESS, operator):
        parser.error("--operator must be a Gno account address")

    root = Path(__file__).resolve().parents[1]

    def git(*command):
        return subprocess.check_output(["git", "-C", str(root), *command], text=True)

    revision = git("rev-parse", "--verify", "--end-of-options", f"{args.revision}^{{commit}}").strip()
    package_path = f"gno.land/r/{args.deployer}/hocku_credit"

    def reviewed(prefix):
        files = {}
        for path in git("ls-tree", "-r", "--name-only", revision, "--", prefix).splitlines():
            name = path.removeprefix(prefix)
            if "/" in name or (name != "gnomod.toml" and
                               (not name.endswith(".gno") or name.endswith("_test.gno"))):
                continue
            files[name] = git("show", f"{revision}:{path}")
        return files

    def set_constant(text, name, value, description):
        pattern = rf'^([ \t]*{name}[ \t]*=[ \t]*)"[^"]*"'
        updated, count = re.subn(pattern, rf'\1"{value}"', text, count=1, flags=re.MULTILINE)
        if count != 1:
            raise ValueError(f"Expected one {description}")
        return updated

    hocku = reviewed("realm/hocku/")
    required = {"gnomod.toml", "invoice_read.gno", "invoice.gno", "strategy.gno", "credit.gno"}
    if not required <= set(hocku):
        raise ValueError("Incomplete Hocku Credit package")
    hocku["gnomod.toml"] = f'module = "{package_path}"\ngno = "0.9"\n'
    for name in hocku:
        hocku[name] = hocku[name].replace("package hocku\n", "package hocku_credit\n", 1)
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedPackage", package_path, "deployed package")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedRevision", revision, "deployed revision")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedStrategyID", STRATEGY_ID, "strategy id")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedStrategyMode", STRATEGY_MODE, "strategy mode")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedCreditOperator", operator, "credit operator")
    if hocku["strategy.gno"].count('deployedAdapterPath     = ""') != 1:
        raise ValueError("Expected an empty adapter path")
    if hocku["strategy.gno"].count('deployedAdapterRevision = ""') != 1:
        raise ValueError("Expected an empty adapter revision")
    bridge = hocku.get("strategy_bridge.gno", "")
    if 'return adapterBinding{}' not in bridge or 'panic("strategy_unavailable")' not in bridge:
        raise ValueError("The credit package must include the disabled adapter bridge")

    args.output.mkdir(parents=True, exist_ok=False)
    package = args.output / "realm"
    package.mkdir()
    for name, body in hocku.items():
        (package / name).write_text(body, encoding="utf-8")
    request = {
        "type": "/vm.m_addpkg",
        "value": {
            "creator": args.deployer,
            "package": {
                "name": "hocku_credit",
                "path": package_path,
                "files": [{"name": key, "body": value} for key, value in hocku.items()],
            },
            "send": "",
            "max_deposit": args.deposit,
        },
    }
    (args.output / "addpkg.json").write_text(json.dumps(request, indent=2) + "\n", encoding="utf-8")
    (args.output / "manifest.json").write_text(json.dumps({
        "revision": revision,
        "asset": "ugnot",
        "strategyId": STRATEGY_ID,
        "strategyMode": STRATEGY_MODE,
        "operator": operator,
        "hockuPath": package_path,
        "deposit": args.deposit,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {package_path} from {revision}; nothing broadcast.")
    print("Fund the operator wallet, then submit addpkg.json and seed the pool.")


if __name__ == "__main__":
    main()
