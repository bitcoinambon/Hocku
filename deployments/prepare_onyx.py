"""Prepare the reviewed invoice-only realm and unsigned Adena AddPackage request."""

import argparse
import json
from pathlib import Path
import re
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--revision", required=True, help="Reviewed Git commit or tag")
    parser.add_argument("--deployer", required=True, help="Public Onyx wallet address")
    parser.add_argument("--output", required=True, type=Path, help="New output directory")
    args = parser.parse_args()
    if not re.fullmatch(r"g1[023456789acdefghjklmnpqrstuvwxyz]{38}", args.deployer):
        parser.error("--deployer must be a Gno account address")

    root = Path(__file__).resolve().parents[1]

    def git(*command):
        return subprocess.check_output(["git", "-C", str(root), *command], text=True)

    revision = git("rev-parse", "--verify", "--end-of-options", f"{args.revision}^{{commit}}").strip()
    prefix = "realm/hocku/"
    local_path = "gno.land/r/demo/hocku"
    package_path = f"gno.land/r/{args.deployer}/hocku"
    files = []
    for path in git("ls-tree", "-r", "--name-only", revision, "--", prefix).splitlines():
        name = path.removeprefix(prefix)
        if "/" in name or (name != "gnomod.toml" and (not name.endswith(".gno") or name.endswith("_test.gno"))):
            continue
        body = git("show", f"{revision}:{path}")
        if name in {"gnomod.toml", "invoice_read.gno"}:
            if body.count(local_path) != 1:
                raise ValueError(f"Unexpected local path in {name}")
            body = body.replace(local_path, package_path)
        if name == "invoice_read.gno":
            if body.count('"local-development"') != 1 or 'deployedStrategyMode = "unconfigured"' not in body:
                raise ValueError("Expected the unconfigured invoice-only realm")
            body = body.replace('"local-development"', f'"{revision}"')
        files.append({"name": name, "body": body})
    if not {"gnomod.toml", "invoice_read.gno", "invoice.gno"} <= {file["name"] for file in files}:
        raise ValueError("Incomplete realm")

    args.output.mkdir(parents=True, exist_ok=False)
    package = args.output / "realm"
    package.mkdir()
    for file in files:
        (package / file["name"]).write_text(file["body"], encoding="utf-8")
    request = {
        "type": "/vm.m_addpkg",
        "value": {
            "creator": args.deployer,
            "package": {"name": "hocku", "path": package_path, "files": files},
            "send": "",
            "max_deposit": "5000000ugnot",
        },
    }
    (args.output / "addpkg.json").write_text(json.dumps(request, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {package_path} from {revision}; nothing broadcast.")


if __name__ == "__main__":
    main()
