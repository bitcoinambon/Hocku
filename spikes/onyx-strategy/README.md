# P01 Onyx strategy discovery

Run `python3 spikes/onyx-strategy/discover.py` from the workspace root. The script uses only public reads and prints package implementations, pool/position reads, quotes in both directions, and source fingerprints and direct-call guards. Amounts are integer token units; the wGNOT contract uses one base unit per native ugnot despite its token metadata displaying zero decimals. The GNS quote input uses six decimals.

The observed GnoSwap route trades only between **wGNOT** and **GNS**. The deployed GNOT wrapper checks `runtime.AssertOriginCall()` for both deposit and withdrawal. A call from a Hocku realm cannot use those methods to move native `ugnot` into or out of this route. An EOA unwrap performed later would move funds outside Hocku’s atomic settlement and cannot establish the required goal credit and remaining-principal floor.

AleLend supplies and withdraws native `ugnot`, but its deployed `Supply` and `Withdraw` require the immediate caller to be a user call. This likewise prevents using the deployed methods from a Hocku adapter. The script does not claim either source is categorically incapable of supporting a different integration; it checks the exposed paths evaluated here.

## Reopening the gate

For a replacement native-GNOT strategy or separately approved conversion mechanism, first inspect the deployed authorization boundary. A Hocku-owned position must be funded and redeemed from the realm without exchanging custody for an operator signature. The same transaction must be able to inspect executable net value, redeem partial surplus with a minimum, receive native ugnot, and reject the operation if the residual position fails the principal floor.

Once that is established, use two test accounts, record a small deposit and an independently readable net quote, then prove a partial native redemption, repeat/floor/minimum and foreign-owner rejections, and a full exit. Save confirmed hashes, before/after cash and position deltas, and gas and storage charges. See the [P01 verification record](../../docs/verifikasi/P01-feasibility-and-repository-baseline.md). No release mode is verified until those checks pass.
