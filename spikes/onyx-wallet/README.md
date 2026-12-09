# P01 Onyx wallet probe

This disposable harness compares a direct `MsgCall` with a call forwarded through another realm. It can receive exactly 1,000 native ugnot, let its depositor change a counter, and return the deposit to that same account. It is separate from the Hocku app and requires a fresh receiver per run or a refund before claiming it again.

## Local verification

On Linux, download `gno`, `gnokey`, `gnodev`, `CHECKSUMS.txt`, and source from the [v1.8.1-rc.1 release](https://github.com/gnolang/gno/releases/tag/v1.8.1-rc.1). Verify binary checksums against the release manifest. Set `GNO_ROOT` to its extracted source tree. Replace the executable paths below with the ones used locally.

```sh
node --test spikes/onyx-wallet/arena.test.mjs
python3 spikes/onyx-wallet/check_local.py \
  --gnokey /path/to/gnokey --gnodev /path/to/gnodev --gno-root "$GNO_ROOT"
```

The live local check creates two disposable accounts in a temporary keybase on `127.0.0.1`, signs and checks committed calls, and asserts cash movements independently of gas and storage fees. It waits for the first block before signing, and sets `GNOROOT` so the prebuilt runner can find the standard library. Rejected local cases use the CLI’s preflight. Node tests exercise a test double of Adena separately.

## Onyx signing check

1. In a disposable browser profile install [Adena](https://www.adena.app/). Use two funded, non-session test accounts A/B and an authorized deployer. Select `onyx-1`, RPC `https://rpc.onyx.testnets.gno.land`. Use the [faucet](https://faucet.gno.land/) for test funds; keep signing material out of the workspace.
2. Copy `receiver/` and `forwarder/` to a disposable build directory. In each copy’s `gnomod.toml`, replace `gno.land/r/demo/` with `gno.land/r/<deployer-address>/`; make the same replacement in `forwarder/forward.gno` for the receiver import. Upload the receiver first, wait for it to be readable, then upload the forwarder. With `gnokey maketx addpkg`, pass `-pkgpath`, `-pkgdir`, `-chainid onyx-1`, `-remote https://rpc.onyx.testnets.gno.land`, and gas/storage limits approved by the deployer. Use `-simulate only` before any live broadcast. Resolve both paths to the two probes; do not point the harness at another application.
3. Run `python3 -m http.server 8765 --bind 127.0.0.1 --directory spikes/onyx-wallet`; open `http://127.0.0.1:8765/`. Enter the public deployer address, connect A, and submit direct and forwarded `Observe`. The first should identify A as immediate caller and origin; the second should identify the forwarder as immediate caller and A only as origin.
4. Record A’s and the receiver’s native balances. Submit `Fund receiver` and compare committed balance changes: exactly 1,000 ugnot goes to the receiver. Record actual gas payment and storage deposit separately. Reject another requested signature, switch account to B and refresh, then attempt `Touch as direct owner`. Switch networks and verify preflight blocks calls without a prompt or broadcast. Reconnect A, attempt forwarded `Touch`, and confirm neither unauthorized attempt changed the counter. Use direct owner `Touch` and refund the probe.
5. Capture extension version, confirmed hashes, heights, gas/storage fields, balances and probe output in the [P01 record](../../docs/verifikasi/P01-feasibility-and-repository-baseline.md). The wallet response is diagnostic; independently reconcile against chain state and confirmed operation data. The public RPC reported tx indexing off during discovery, so use indexed evidence where available or retrieve and match the transaction at the known block height and check its execution result.
