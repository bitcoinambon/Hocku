import { useEffect, useState } from "react";
import { explorerTransaction, type Deployment } from "../../chain/manifest";
import { formatGnot, type ReserveSnapshot } from "../../chain/rpc";
import { TransactionStatus } from "../../components/TransactionStatus";
import { Button, Card, Field } from "../../components/ui";
import { reserveIntent, type ReserveMethod } from "./intent";
import { useReserveWrite } from "./useReserve";

const labels = {
  DeployReserve: { title: "Deploy reserve", action: "Deploy reserve", amount: "Deployment amount (GNOT)", minimum: "Minimum net value (GNOT)" },
  SweepEarnings: { title: "Move earnings", action: "Move earnings to goal", amount: "Maximum earnings (GNOT)", minimum: "Minimum payout (GNOT)" },
  ExitStrategy: { title: "Exit strategy", action: "Close position", amount: "", minimum: "Minimum payout (GNOT)" },
  WithdrawIdle: { title: "Withdraw idle reserve", action: "Withdraw idle reserve", amount: "Idle withdrawal amount (GNOT)", minimum: "" },
  WithdrawGoal: { title: "Withdraw goal funds", action: "Withdraw to wallet", amount: "Goal withdrawal amount (GNOT)", minimum: "" },
} as const;

const receiptLabels: Record<ReserveMethod, string> = {
  DeployReserve: "Deployed basis",
  SweepEarnings: "Credited to goal",
  ExitStrategy: "Returned to idle reserve",
  WithdrawIdle: "Sent to owner wallet",
  WithdrawGoal: "Sent to owner wallet",
};

export function ReserveAction({ method, deployment, snapshot, refresh }: {
  method: ReserveMethod; deployment?: Deployment; snapshot?: ReserveSnapshot; refresh: () => void;
}) {
  const write = useReserveWrite(deployment, method, snapshot, refresh);
  const [amount, setAmount] = useState("");
  const [minimum, setMinimum] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const spec = labels[method];
  const attempt = write.current?.attempt;
  const strategyWrite = method === "DeployReserve" || method === "SweepEarnings";
  const exit = method === "ExitStrategy";
  const cash = method === "WithdrawIdle" || method === "WithdrawGoal";
  useEffect(() => {
    if (!snapshot || cash) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [snapshot, cash]);

  let error: string | undefined;
  if (!snapshot) error = "A verified account balance is required.";
  else if (strategyWrite && (!deployment || deployment.strategyMode === "unconfigured")) error = "No enabled strategy is available.";
  else {
    try { reserveIntent(method, snapshot, amount, minimum, now); }
    catch (caught) { error = caught instanceof Error ? caught.message : "Action unavailable."; }
  }
  const knownBlock = !snapshot || !error?.startsWith("Enter ");
  const net = snapshot?.quote.netUgnot;
  const basis = snapshot?.account.deployedBasis;
  const showLoss = exit && net != null && basis !== undefined && BigInt(net) < BigInt(basis);
  const unavailableExit = exit && snapshot && snapshot.account.positionVersion !== "0" && net == null;

  return <Card title={spec.title}>
    {method === "DeployReserve" && <p>Move idle cash into one strategy position.</p>}
    {method === "SweepEarnings" && <p>Move eligible earnings above the deployed basis into your goal.</p>}
    {exit && <p>Close the entire position and move its actual proceeds to idle reserve.</p>}
    {showLoss && <p className="reserve-warning" role="status">
      The estimate is {formatGnot(net!)} against {formatGnot(basis!)} deployed. Closing may realize a loss.
    </p>}
    {unavailableExit && <p className="reserve-warning" role="status">
      No estimate is available. Set the minimum you are willing to receive, or enter 0 to accept no payout.
    </p>}
    {cash && snapshot && <p>Recipient: <strong className="wallet-address">{snapshot.account.owner}</strong></p>}
    <form className="stack" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (!error && write.canSubmit) void write.submit(amount, minimum);
    }}>
      {spec.amount && <Field label={spec.amount} inputMode="decimal" value={amount}
        onChange={(event) => setAmount(event.target.value)} />}
      {spec.minimum && <Field label={spec.minimum} inputMode="decimal" value={minimum}
        onChange={(event) => setMinimum(event.target.value)}
        hint={exit ? "Enter an explicit minimum, including 0 if acceptable." : undefined} />}
      {error && (knownBlock || Boolean(amount || minimum)) && <p className="fine-print" role="status">{error}</p>}
      <Button type="submit" disabled={Boolean(error) || !write.canSubmit}>{spec.action}</Button>
    </form>
    {attempt && <TransactionStatus status={attempt.status} />}
    {attempt?.status === "confirmed" && attempt.receiptAmount !== undefined && attempt.hash && deployment &&
      <div className="stack">
        <p>{receiptLabels[method]}: <strong>{formatGnot(attempt.receiptAmount)}</strong> · Onyx testnet</p>
        <a href={explorerTransaction(deployment, attempt.hash)} target="_blank" rel="noreferrer">View transaction in explorer</a>
      </div>}
    {write.current?.error && <p role="alert">{write.current.error}</p>}
    {(attempt?.status === "unknown" || attempt?.status === "pending" || write.current?.error) &&
      <Button variant="tertiary" aria-disabled={Boolean(write.current?.busy)} onClick={() => {
        if (!write.current?.busy) void write.check();
      }}>Check transaction</Button>}
  </Card>;
}
