"""Prepare the funded Simulation-mode fixture and a new Hocku realm.

The output contains two reviewed packages and unsigned ``/vm.m_addpkg``
messages. Nothing is broadcast. The fixture must be deployed first, funded,
and then the Hocku realm can be deployed with its pinned adapter path.
"""

import argparse
import json
from pathlib import Path
import re
import subprocess


ADDRESS = r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}"
STRATEGY_ID = "onyx-fixture-v1"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True, help="Reviewed Git commit or tag")
    parser.add_argument("--deployer", required=True, help="Public Onyx wallet address")
    parser.add_argument("--operator", help="Fixture demo operator (default: deployer)")
    parser.add_argument("--output", required=True, type=Path, help="New output directory")
    parser.add_argument("--hocku-deposit", default="20000000ugnot",
                        help="Maximum storage deposit for the Hocku package")
    parser.add_argument("--fixture-deposit", default="5000000ugnot",
                        help="Maximum storage deposit for the fixture package")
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
    fixture_path = f"gno.land/r/{args.deployer}/hocku_fixture"
    hocku_path = f"gno.land/r/{args.deployer}/hocku_sim"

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

    fixture = reviewed("realm/fixture/")
    if not {"gnomod.toml", "fixture.gno"} <= set(fixture):
        raise ValueError("Incomplete fixture package")
    fixture["gnomod.toml"] = f'module = "{fixture_path}"\ngno = "0.9"\n'
    fixture["fixture.gno"] = set_constant(
        fixture["fixture.gno"], "selfPath", fixture_path, "fixture self path")
    fixture["fixture.gno"] = set_constant(
        fixture["fixture.gno"], "revision", revision, "fixture revision")
    fixture["fixture.gno"] = set_constant(
        fixture["fixture.gno"], "custodian", hocku_path, "fixture custodian")
    fixture["fixture.gno"] = set_constant(
        fixture["fixture.gno"], "operator", operator, "fixture operator")

    hocku = reviewed("realm/hocku/")
    if not {"gnomod.toml", "invoice_read.gno", "invoice.gno", "strategy.gno"} <= set(hocku):
        raise ValueError("Incomplete Hocku package")
    hocku["gnomod.toml"] = f'module = "{hocku_path}"\ngno = "0.9"\n'
    for name in hocku:
        hocku[name] = hocku[name].replace("package hocku\n", "package hocku_sim\n", 1)
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedPackage", hocku_path, "deployed package")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedRevision", revision, "deployed revision")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedStrategyID", STRATEGY_ID, "strategy id")
    hocku["invoice_read.gno"] = set_constant(
        hocku["invoice_read.gno"], "deployedStrategyMode", "simulation", "strategy mode")
    hocku["strategy.gno"] = set_constant(
        hocku["strategy.gno"], "deployedAdapterPath", fixture_path, "adapter path")
    hocku["strategy.gno"] = set_constant(
        hocku["strategy.gno"], "deployedAdapterRevision", revision, "adapter revision")

    bridge = git("show", f"{revision}:realm/testdata/simulation_bridge.gno.fixture")
    bridge = bridge.replace("package hocku\n", "package hocku_sim\n", 1)
    if bridge.count("gno.land/r/demo/hocku_fixture") != 1:
        raise ValueError("Unexpected fixture path in bridge")
    bridge = bridge.replace("gno.land/r/demo/hocku_fixture", fixture_path)
    hocku["strategy_bridge.gno"] = bridge

    args.output.mkdir(parents=True, exist_ok=False)
    fixture_dir = args.output / "fixture"
    hocku_dir = args.output / "realm"
    fixture_dir.mkdir()
    hocku_dir.mkdir()
    for name, body in fixture.items():
        (fixture_dir / name).write_text(body, encoding="utf-8")
    for name, body in hocku.items():
        (hocku_dir / name).write_text(body, encoding="utf-8")

    def request(name, path, files, deposit):
        return {
            "type": "/vm.m_addpkg",
            "value": {
                "creator": args.deployer,
                "package": {"name": name, "path": path,
                            "files": [{"name": key, "body": value} for key, value in files.items()]},
                "send": "",
                "max_deposit": deposit,
            },
        }

    (args.output / "addpkg-fixture.json").write_text(
        json.dumps(request("hocku_fixture", fixture_path, fixture, args.fixture_deposit), indent=2) + "\n",
        encoding="utf-8")
    (args.output / "addpkg-hocku.json").write_text(
        json.dumps(request("hocku_sim", hocku_path, hocku, args.hocku_deposit), indent=2) + "\n",
        encoding="utf-8")
    (args.output / "manifest.json").write_text(json.dumps({
        "revision": revision,
        "asset": "ugnot",
        "strategyId": STRATEGY_ID,
        "strategyMode": "simulation",
        "operator": operator,
        "fixturePath": fixture_path,
        "hockuPath": hocku_path,
        "fixtureDeposit": args.fixture_deposit,
        "hockuDeposit": args.hocku_deposit,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {fixture_path} and {hocku_path} from {revision}; nothing broadcast.")
    print("Deploy the fixture first, fund it, then deploy the Hocku package.")


if __name__ == "__main__":
    main()
