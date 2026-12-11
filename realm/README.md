# Hocku Gno realm

The realm implements owner-scoped accounting (P03) and invoice lifecycle
and settlement (P05) in `hocku/`. The module path `gno.land/r/demo/hocku`
is for local development. Verified Onyx deployments are pinned in
`web/src/chain/manifest.ts` and listed in the root README.

## Contract boundary

- `GetAccount(owner)` returns a copy containing the owner, idle reserve, goal
  balance, lifetime swept earnings and deployed basis, all monetary fields in
  integer ugnot. An address passed here selects public data; it authorizes nothing.
- Future payable entry points call `runtime.AssertOriginCall()` at the entry
  point, then `requirePayment(cur, expected)`. This validates the exact single
  native-coin envelope and the direct caller. For owner mutations use
  `directOwner(cur)` and reject attached funds where the method is not payable.
- Account cash is updated through `replaceAccount`. It maintains the total of
  idle and goal liabilities and checks it against native realm cash without
  iterating over accounts. Position basis is read from the separate position
  record, and is not a cash liability. A raw transfer increases cash but cannot
  change anyone's ledger.
- `creditIdle` and `creditGoal` are private helpers. An eventual caller must
  verify the source and actual receipt of funds before crediting a user. The
  goal mutation currently models the native-GNOT PRD; a wGNOT goal will need
  separate denomination and custody checks.
- `withdrawCash` debits the chosen ledger and sends only to the authenticated
  owner. A panic aborts the bank move and realm state together. Gas charged by
  the chain on a failed transaction is separate.
- `splitAmount` floors the reserve and assigns the remainder to spendable. The
  quotient/remainder calculation supports positive signed 64-bit ugnot amounts
  without overflowing the intermediate product.

Test-only seed and fault methods are kept outside the realm package and
never included by its normal build.

## Invoice lifecycle

| Realm function | Contract |
|---|---|
| `CreateInvoice(amount, reserveBps, expiryHeight, requestID)` | A wallet signs with no attached funds. The payee is the signer. The return value is an opaque invoice ID. `0` means no expiry; any other height must be in the future. |
| `GetInvoice(id)` / `GetInvoiceJSON(id)` | Public metadata by ID. Expiry is effective at or after the height. JSON amounts and heights are decimal strings, and the payment record appears only after settlement. The additive `credit` record is zero-valued until the invoice is financed. |
| `ListInvoiceIDs(owner, offset, limit)` | Public owner-filtered read in creation order. Use a zero-based offset and a page size of 1–50. |
| `ListInvoicesJSON(owner, offset, limit)` | The same page as invoice projections for the web dashboard. |
| `CancelInvoice(id, requestID)` | Only the payee can cancel an open, unexpired invoice. The call rejects attached funds. |
| `PayInvoice(id, requestID)` | A direct wallet call attaches exactly the invoice amount in native ugnot. The spendable transfer, idle-reserve credit and Paid record commit or roll back together. |
| `GetOperationHeightJSON(caller, requestID)` | Returns a JSON string height or `null`. It is a block lookup hint; verify against the successful delivery and its `HockuOperation` event. |

Use `hocku:<lowercase UUID>` for each operation. An ID is unique per signer,
so another wallet cannot consume it. For frontend recovery, the generic
`CreateInvoice` event uses resource ID `new`; its `InvoiceCreated` event
contains the assigned invoice ID. Cancellation and payment use the invoice
ID directly. No private labels, contacts, or descriptions are stored. Invoice
IDs are opaque links, not access controls.

For 100 GNOT and 2,000 bps, a payment sends 80 GNOT from the transaction
envelope, credits 20 GNOT to idle reserve, and publishes the actual split.
The payer pays chain fees and any storage deposit separately. A raw bank
transfer does not settle the invoice. No strategy or strategy-mode check is
in the payment path.

## Strategy boundary

`DeployReserve(amount, minimumOutput, deadlineHeight, requestID)` accepts
only a direct owner call with no attached funds. It commits one position per
owner, validates the adapter's ownership and denomination, and debits only
the native cash actually spent. Any unused funds returned by the adapter
remain idle. The initial conservative net quote must meet `minimumOutput`;
this limit does not change the recorded basis.

`GetReservePosition(owner)` reads the position and its version.
`QuoteStrategy(owner)` reports net ugnot and availability separately. An
available zero quote is not a missing estimate. `redeemNative` is private:
it validates actual native cash received, the payout bounds and whether the
adapter has closed or retained the position as requested. P08 applies the
principal floor to public earnings sweeps and handles exit ledger updates.

The checked-in bridge is unconfigured. Pinning a live adapter requires
reviewed source, a fixed path and revision, and the signed Onyx evidence in
P01. No setup transaction can change these bindings. The configured adapter
used by the local test harness is excluded from the normal build and is not
a deployable Simulation mode.

## Earnings and cash exits

| Realm function | Contract |
|---|---|
| `GetAccountJSON(owner)` | Reads owner cash, historical swept earnings, and deployed basis as ugnot strings. |
| `QuoteSweep(owner)` / `QuoteSweepJSON(owner)` | Returns quote status, basis, conservative net redeemable value, eligible surplus, position version, and observed block height. The JSON view uses `null` for unavailable value/surplus. |
| `SweepEarnings(maximum, minimum, expectedVersion, deadlineHeight, requestID)` | Revalues the owned position at execution, caps redemption to `max(0, net − basis)`, verifies native cash received, and rejects any post-sweep value below basis. Credits actual proceeds to goal and advances the position version. |
| `ExitStrategy(minimum, expectedVersion, deadlineHeight, requestID)` | Closes exactly the reviewed position. Allows a loss, verifies closure and actual native receipt, credits idle, and clears active basis. Set minimum to zero only when willing to receive nothing. |
| `WithdrawGoal(amount, requestID)` / `WithdrawIdle(amount, requestID)` | Debits one owner cash ledger and pays the direct signer in native `ugnot`. No strategy call occurs. |

The signed operations reject attached funds. Use a request ID as for invoices.
The deadline is inclusive; the quote block is informational and never
authorizes execution. The version is mandatory for exits and sweeps so an
old action cannot target a later deposit. `HockuOperation.resource_id` is
the expected version for sweep/exit and `idle` or `goal` for withdrawals.
Clients should reconcile prior attempts before starting another intentional
withdrawal from the same ledger.

Example: a position with 20 GNOT basis and 21 GNOT net value can send 1 GNOT
to the goal only if the residual position is still worth at least 20 GNOT
after redemption. Lifetime swept earnings are historical; they are never
subtracted again. A subsequent full exit at 18 GNOT credits 18 GNOT idle.
These interfaces use the current native-GNOT PRD; the wGNOT goal proposal
would require a separate denomination and custody decision.

## Hocku Credit mode

`hocku-credit` is an optional internal strategy bound at build time. It has
no adapter and no external protocol dependency. Native cash is reclassified
from idle reserve into a share-based pool; no native transfer leaves the
realm when a reserve position is opened.

| Realm function | Contract |
|---|---|
| `DeployReserve(...)` in credit mode | Converts idle reserve into pool shares at the current senior NAV and records the position basis as the resulting value. One active position per owner. |
| `FinanceInvoice(id, advanceBps, requestID)` | The payee finances an open, expiring invoice. Only the spendable share is advanced, at no more than 9,000 bps, and the invoice reserve split is unchanged. The pool must retain 10% of senior assets as cash after the advance. A financed invoice cannot be canceled. |
| `PayInvoice(id, requestID)` | For a financed invoice, the client still pays the exact invoice amount. The pool receives the spendable share and the payee receives only the reserve share. The receipt records both the advance and the pool proceeds. |
| `MarkDefault(id, requestID)` | Anyone may write off an expired financed invoice. Junior capital absorbs the advance first; senior NAV falls only by the uncovered shortfall. |
| `DepositJunior(requestID)` / `WithdrawJunior(amount, requestID)` | Operator-only first-loss capital. Junior earns no yield and cannot be withdrawn while receivables are outstanding. |
| `GetCreditPoolJSON()` / `GetCreditPositionJSON(owner)` | Public pool and position views. Receivables are carried at advance cost, so only realized discounts appear in senior assets. |

A sweep redeems shares at NAV and credits only the surplus above the
position basis. A full exit returns the owner's whole share value, is
limited to available senior cash, and is rejected when it would leave
outstanding receivables with no shareholders. Rounding always favors the
remaining pool. The mode is not principal-protected unless junior coverage
equals or exceeds all outstanding advances; the client must not advertise an
APY.

## Run checks

Use the Gno `v1.8.1-rc.1` binaries and matching extracted source tree from P01.
Set `GNOROOT` and add `gno`, `gnodev` and `gnokey` to `PATH`.

```sh
cd realm/hocku
gno fmt -diff .
gno lint .
gno test -v .
cd ../..
python3 realm/check_local.py --gnokey "$(command -v gnokey)" \
  --gnodev "$(command -v gnodev)" --gno-root "$GNOROOT"
PYTHONDONTWRITEBYTECODE=1 python3 realm/check_invoice.py \
  --gnokey "$(command -v gnokey)" --gnodev "$(command -v gnodev)" \
  --gno-root "$GNOROOT"
```

The second check starts a loopback `gnodev` node with an isolated keybase and
temporary copies of the realm plus the test fixtures. It broadcasts the
failure cases to that local node instead of stopping at CLI simulation.
The [P03 verification record](../docs/verifikasi/P03-gno-realm-and-accounting-core.md)
contains the resulting snapshots and outcomes.

The invoice suite also uses three disposable signers. It instruments a
temporary package copy for the bank-transfer and late-persistence failure
checks, submits competing payments, and verifies the receipt against the
committed block. See [P05 verification](../docs/verifikasi/P05-invoice-lifecycle-and-payment-split.md).

To verify P07, run `realm/check_strategy.py` with the same tool arguments.
Run it once normally and once with `HOCKU_TEST_STRATEGY=1`. The second run
stages a separate test adapter and private-redemption test entry points in a
temporary workspace. See [P07 verification](../docs/verifikasi/P07-reserve-and-strategy-adapter.md).

Run `realm/check_earnings.py` with the same tool arguments for P08. This
suite uses the disposable adapter to fund controlled valuation changes
with actual local test funds and exercises the public Hocku entry points.
See [P08 verification](../docs/verifikasi/P08-earnings-sweep-and-goal-accounting.md).

Run `realm/check_credit.py` with the same tool arguments for P13. It stages
the `hocku-credit` binding in a temporary copy, runs a successful
finance/repay/sweep/exit cycle, a liquidity-floor rejection, a covered
default and an uncovered default, and reconciles custody against the pool
and owner ledgers. See
[P13 verification](../docs/verifikasi/P13-hocku-credit-yield.md).

The credit deployment package is generated by
`deployments/prepare_credit.py`; it pins the operator and contains no
adapter or fixture. Do not submit it without reviewing the storage deposit
and recording the Onyx transaction separately.
