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

## Yield Simulation mode (feature branch)

The funded Simulation-mode strategy is a separate deployment. It does not
claim market yield: the demo operator moves native ugnot that was already
deposited into the fixture. The web labels the deployment **Simulation
mode**.

```sh
python3 deployments/prepare_simulation.py --revision <reviewed-commit> \
  --deployer <public-onyx-address> --operator <demo-operator> \
  --output /tmp/hocku-simulation
```

This writes two packages: `hocku_fixture` and `hocku_sim`, plus unsigned
`addpkg-fixture.json` and `addpkg-hocku.json` requests and a manifest.
The default deposit caps are 5 GNOT for the fixture and 20 GNOT for Hocku;
review the simulated actual storage deposits before signing.

1. Deploy the fixture first. Read its address with
   `vm/qeval '<fixture path>.Address()'`.
2. Send the pre-funded demo amount to that address from the operator wallet.
   The fixture tracks unallocated funds; the operator cannot withdraw Hocku
   positions.
3. Deploy the Hocku package second. It pins the fixture path and revision.
4. Verify `DeploymentIdentityJSON()` reports the expected package address,
   `onyx-fixture-v1`, `simulation`, `ugnot` and the reviewed revision.
5. Create and pay an invoice, deploy reserve, call
   `<fixture path>.Accrue(reference, amount)` from the operator, then move
   the eligible surplus to the goal through the web. The UI must show the
   simulation label and the fixture-funded source.

Do not describe the accrual as external protocol yield. A loss scenario
must name the fixture's unallocated balance as the destination of the
written-down value.
