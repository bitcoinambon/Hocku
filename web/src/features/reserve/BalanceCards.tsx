import { Badge, Button } from "../../components/ui";
import { type Deployment } from "../../chain/manifest";
import { formatGnot, type ReserveSnapshot } from "../../chain/rpc";

export function StrategyMode({ deployment }: { deployment?: Deployment }) {
  if (deployment?.strategyMode === "simulation") {
    return <div className="strategy-mode">
      <Badge tone="warning">Simulation mode</Badge>
      <p className="fine-print">Earnings are credited from pre-funded test tokens.</p>
    </div>;
  }
  return <Badge tone={deployment?.strategyMode === "external" ? "neutral" : "warning"}>
    {deployment?.strategyMode === "external" ? `Strategy: ${deployment.strategyId}` : "Strategy unavailable"}
  </Badge>;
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
      <h2 id="summary-title">Funds overview</h2>
      <StrategyMode deployment={deployment} />
    </div>
    <dl className="balances" aria-busy={busy}>
      {cells.map(([label, value]) => <div key={label}>
        <dt>{label}</dt><dd>{value == null ? "Unavailable" : formatGnot(value)}</dd>
      </div>)}
    </dl>
    <div className="reserve-summary-foot">
      <p role="status">{busy ? "Checking confirmed balances…" : message ??
        (quote?.status === "available" ? `Strategy estimate at block ${quote.height}. Onyx test funds.`
          : "Onyx test funds. Strategy estimate unavailable.")}</p>
      {deployment && <Button variant="tertiary" disabled={busy} onClick={refresh}>Refresh balances</Button>}
    </div>
  </section>;
}
