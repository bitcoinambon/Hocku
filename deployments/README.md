# Onyx invoice and split release

This candidate enables native-GNOT invoices and atomic reserve splits.
The realm reports `unconfigured` strategy mode. Live yield is unavailable.

## Prepare from the reviewed revision

```sh
python3 deployments/prepare_onyx.py --revision <reviewed-commit-or-tag> \
  --deployer <public-onyx-address> --output /tmp/hocku-onyx
```

This produces the deployable package and an unsigned `/vm.m_addpkg`
message. The address namespace belongs to the signing account. Only the
module path and deployment identity are substituted from the reviewed
revision. Tests and local adapter fixtures are not included.

Sign the reviewed package using an Adena wallet flow that supports
`/vm.m_addpkg` (wallet signer, not a session key), or your local `gnokey`
keyring. The production Hocku website is not a deployment signer.
Confirm the network is `onyx-1`, review fees and the storage deposit cap
before approving, and verify the transaction succeeded before configuring
the web manifest. Keep wallet credentials outside the repository.

## Verify and publish

1. Record the successful `AddPackage` hash, height, fee and source revision.
   Check `DeploymentIdentityJSON()` against the release package and confirm
   the denomination is `ugnot` and the strategy mode is `unconfigured`.
2. Pin the verified deployment in `web/src/chain/manifest.ts`, including
   its realm address and trusted explorer URL. Build with `npm ci` and
   `npm run build` in `web/`. Host `web/dist` using the supplied rewrites.
3. From separate test wallets, create a 100 GNOT invoice with 20% reserve
   and pay the exact amount. Verify the recipient got 80 GNOT and the
   owner’s idle reserve increased by 20 GNOT. Account for fees separately.
   Reopen the receipt from a clean browser and verify the explorer link.
