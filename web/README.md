# Hocku web

English-language React, Vite and TypeScript frontend. Use Node 22.12 or newer on a supported release and npm. From `web/`:

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

The dev server and preview serve direct application URLs. A production static host must rewrite non-asset routes to `/index.html` and serve built assets normally.

| Route | Shell |
|---|---|
| `/`, `/invoices/new`, `/reserve`, `/goal` | Owner workspace |
| `/pay/:deployment/:invoiceId` | Public payment |
| `/receipt/:deployment/:invoiceId` | Public confirmed receipt |
| `/components` | Development-only component gallery |

An unverified payment link cannot request a signature. The checked-in
allowlist contains the verified Onyx invoice deployment and the separate
Simulation-mode deployment; both are testnet-only. An `onyx-credit` entry is
added only after a confirmed credit deployment. `npm test` uses Node 22
and runs reproducible wallet and RPC doubles; it does not broadcast.

UI primitives live in `src/components/ui.tsx`. Styling pulls from `src/styles/tokens.css` and the [design specification](../docs/PRD/DESIGN.md). Geist Variable and Geist Mono are bundled with their OFL licenses supplied by the pinned packages. Amounts use Geist Mono with tabular figures; display and body copy use Geist Variable. The Hocku, Hocku Credit, and GNOT marks ship from `public/`; original artwork stays local in the ignored `brand/source/` directory.

## Wallet and realm interfaces

- `src/wallet/` integrates the injected Adena API. Account and network changes
  invalidate the previous identity. No private keys, automatic network switch,
  wallet RPC override, or blind retries are used.
- `src/chain/manifest.ts` is the release allowlist. Pin the realm path and
  address, revision, strategy, asset, chain, RPC and explorer before shipping.
  No route or query parameter can supply any of those values.
- The transaction coordinator stores attempt identifiers and optional hash or
  height, never signing credentials or wallet responses. Browser Web Locks
  serialize attempts for the same deployment, account, method and resource.
  A repeated withdrawal should use a new operation-specific resource ID
  (such as a position version), distinct from the previous completed action.
- `DeploymentIdentityJSON()` must return a JSON string with `address`,
  `revision`, `asset`, `strategyId`, `strategyMode` and, for credit
  deployments, `creditOperator`. `GetInvoiceJSON(id)` returns a JSON string
  containing `id`, `payee`, `asset`, `amount` (an integer ugnot string),
  `reserveBps`, `status` and `credit`, or JSON `null`. Paid receipts also
  carry `financed`, `advance` and `poolProceeds`. `GetCreditPoolJSON()`
  returns the pool view. P13 verifies the credit projections; P11 pinned the
  invoice-only deployment.
- The payment transport calls `PayInvoice(id, requestID)` with the exact
  attached ugnot and puts the same request ID in the tx memo. The realm must
  bind the request ID to the runtime signer and resource, emit
  `HockuOperation` with `request_id`, `caller`, `method`, and `resource_id`,
  and expose `GetOperationHeightJSON(caller, requestID)` (JSON string height or
  `null`). The height is a locator, not proof. The frontend matches the
  event to a successful delivery in that block and hashes the corresponding
  transaction bytes. Neither realm-side access to the tx hash nor RPC tx
  indexing is required for this path.
- Owner invoice actions use `CreateInvoice(amount, reserveBps, expiryHeight, requestID)`
  with resource ID `new` and resolve its generated invoice ID from
  `InvoiceCreated`. `CancelInvoice(id, requestID)` uses the invoice ID as
  resource ID. Both are non-payable.
- A wallet rejection can be retried; an ambiguous submission remains
  blocked until reconciled. A missing event or missing height is not proof
  of failure. A public receipt needs a matching successful `InvoicePaid`
  event, and can be reconstructed without a wallet or local storage.

## Local browser verification

The browser suite drives Chromium through invoices, recovery, reserve
deployment, earnings, loss exits and withdrawals. It intercepts the browser’s Onyx RPC
requests and routes them to a disposable localhost node. A test-only Adena
bridge delegates signing to `gnokey` on that node; no Onyx transactions are
broadcast. Both test manifests can only be enabled in Vite dev mode.

From the repository root, install with `npm --prefix web ci` and set
`CHROME_PATH` to Chromium. With Gno binaries on `PATH` and
`GNOROOT` pointing to the matching tagged source, run:

```sh
PYTHONDONTWRITEBYTECODE=1 npm --prefix web run test:e2e -- \
  --gnokey "$(command -v gnokey)" --gnodev "$(command -v gnodev)" \
  --gno-root "$GNOROOT"
```

Set `HOCKU_VIEWPORT=mobile` to run the interactions at 390 × 844.
Replace `test:e2e` with `test:visual` to compare against the local P10
baselines. Comparison writes actual images without modifying baselines.
`HOCKU_VISUAL=baseline` with `test:e2e` explicitly writes candidate
baselines. Use the recorded Chromium version and platform for pixel
comparisons. See the [P10 verification record](../docs/verifikasi/P10-receipts-recovery-and-end-to-end-testing.md).
