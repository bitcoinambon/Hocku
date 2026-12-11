import { Badge, Button } from "../../components/ui";
import { type Deployment } from "../../chain/manifest";
import { formatGnot, type CreditPool, type ReserveSnapshot } from "../../chain/rpc";
import { formatRate } from "../invoices/amounts";

export function StrategyMode({ deployment }: { deployment?: Deployment }) {
  if (deployment?.strategyMode === "simulation") {
    return <div className="strategy-mode">
      <Badge tone="warning">Simulation mode</Badge>
      <p className="fine-print">Earnings are credited from pre-funded test tokens.</p>
    </div>;
  }
  if (deployment?.strategyMode === "hocku-credit") {
    return <div className="strategy-mode">
      <span className="product-badge">
        <img src={`${import.meta.env.BASE_URL}hocku-credit-logo.webp`} alt="" width="20" height="20" />
        <Badge tone="positive">Hocku Credit</Badge>
      </span>
      <p className="fine-print">Internal invoice pool. Yield is recognized only when clients repay; no APY or principal guarantee.</p>
    </div>;
  }
  return <Badge tone={deployment?.strategyMode === "external" ? "neutral" : "warning"}>
    {deployment?.strategyMode === "external" ? `Strategy: ${deployment.strategyId}` : "Strategy unavailable"}
  </Badge>;
}

function CreditPoolSummary({ pool }: { pool: CreditPool }) {
  const outstanding = pool.receivables !== "0";
  return <div className="credit-pool">
    <div className="credit-pool-head">
      <img className="credit-pool-mark" src={`${import.meta.env.BASE_URL}hocku-credit-logo.webp`} alt="" width="36" height="36" />
      <h3>Hocku Credit pool</h3>
    </div>
    <dl className="balances">
      <div><dt>Senior assets</dt><dd>{formatGnot(pool.seniorAssets)}</dd></div>
      <div><dt>Receivables at cost</dt><dd>{formatGnot(pool.receivables)}</dd></div>
      <div><dt>Realized yield</dt><dd>{formatGnot(pool.realizedYield)}</dd></div>
      <div><dt>Junior buffer</dt><dd>{formatGnot(pool.junior)}</dd></div>
      <div><dt>Available senior cash</dt><dd>{formatGnot(pool.availableLiquidity)}</dd></div>
      <div><dt>Junior coverage</dt><dd>{outstanding ? formatRate(pool.coverageBps) : "No advances"}</dd></div>
    </dl>
    <p className="fine-print">{outstanding
      ? `Junior capital covers ${formatRate(pool.coverageBps)} of outstanding advances. An uncovered default reduces senior value.`
      : "No advances are outstanding. Realized yield appears only after a financed invoice is repaid."}</p>
  </div>;
}

export function BalanceCards({ snapshot, deployment, busy, message, refresh }: {
  snapshot?: ReserveSnapshot; deployment?: Deployment; busy: boolean; message?: string; refresh: () => void;
}) {
  const cash = snapshot?.account;
  const quote = snapshot?.quote;
  const cells = [
    ["Idle reserve", cash?.idleReserve],
    ["Deployed basis", cash?.deployedBasis],
    ["Estimated live value", quote?.netUgnot],
    ["Eligible earnings", quote?.eligible],
    ["Goal balance", cash?.goalBalance],
  ] as const;
  return <section className="summary" aria-labelledby="summary-title">
    <div className="reserve-summary-head">
      <div className="summary-title">
        <h2 id="summary-title">Funds overview</h2>
        <span className="token-chip"><img src={`${import.meta.env.BASE_URL}gnot-logo.webp`} alt="" width="16" height="16" />GNOT</span>
      </div>
      <StrategyMode deployment={deployment} />
    </div>
    <dl className="balances" aria-busy={busy}>
      {cells.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value == null ? "Unavailable" : formatGnot(value)}</dd>
      </div>)}
    </dl>
    {snapshot?.creditPool && <CreditPoolSummary pool={snapshot.creditPool} />}
    <div className="reserve-summary-foot">
      <p role="status">{busy ? "Checking confirmed balances…" : message ??
        (quote?.status === "available" ? `Strategy estimate at block ${quote.height}. Onyx test funds.`
          : "Onyx test funds. Strategy estimate unavailable.")}</p>
      {deployment && <Button variant="tertiary" disabled={busy} onClick={refresh}>Refresh balances</Button>}
    </div>
  </section>;
}
