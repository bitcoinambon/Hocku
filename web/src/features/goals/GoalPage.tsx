import { formatGnot } from "../../chain/rpc";
import { Button, Card } from "../../components/ui";
import { PageHeading } from "../../routes/PageHeading";
import { WalletWelcome } from "../../components/WalletWelcome";
import { useWallet } from "../../wallet/context";
import { StrategyMode } from "../reserve/BalanceCards";
import { ReserveAction } from "../reserve/ReserveAction";
import { useReserve } from "../reserve/useReserve";

export function Goal() {
  const { state } = useWallet();
  const view = useReserve();
  const account = view.snapshot?.account;
  return <div className="owner-workspace">
    <PageHeading title="Goal" description="See realized earnings set aside for your next bill." />
    {state.status === "connected" ? <div className="workspace-cards">
      <Card title="Goal funding">
        <StrategyMode deployment={view.deployment} />
        <dl className="detail-list">
          <div><dt>Goal balance</dt><dd>{account ? formatGnot(account.goalBalance) : "Unavailable"}</dd></div>
          <div><dt>Total realized earnings</dt><dd>{account ? formatGnot(account.totalSwept) : "Unavailable"}</dd></div>
        </dl>
        <p role="status">{view.busy ? "Checking confirmed goal funds…" : view.message ??
          (account?.goalBalance === "0" ? "No funds in this goal yet." : "Onyx test funds.")}</p>
        <p>Withdraw to your wallet. Pay the vendor separately.</p>
        {view.deployment && <Button variant="tertiary" disabled={view.busy} onClick={view.refresh}>Refresh goal</Button>}
      </Card>
      <ReserveAction key={view.owner} method="WithdrawGoal" {...view} />
    </div> : <WalletWelcome>Connect Adena on Onyx to see what you’ve set aside and withdraw funds to your wallet.</WalletWelcome>}
  </div>;
}
