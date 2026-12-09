import { PageHeading } from "../../routes/PageHeading";
import { WalletWelcome } from "../../components/WalletWelcome";
import { useWallet } from "../../wallet/context";
import { BalanceCards } from "./BalanceCards";
import { ReserveAction } from "./ReserveAction";
import { useReserve } from "./useReserve";

export function DashboardBalances() {
  return <BalanceCards {...useReserve()} />;
}

export function Reserve() {
  const { state } = useWallet();
  const view = useReserve();
  const actions = ["DeployReserve", "SweepEarnings", "ExitStrategy", "WithdrawIdle"] as const;
  return <div className="owner-workspace reserve-workspace">
    <PageHeading title="Reserve" description="Review what you’ve set aside and manage your GNOT." />
    {state.status === "connected" ? <>
      <BalanceCards {...view} />
      <div className="workspace-cards">
        {actions.map((method) => <ReserveAction key={`${view.owner}:${method}`} method={method} {...view} />)}
      </div>
    </> : <WalletWelcome>Connect Adena on Onyx to view your reserve, strategy estimates, and withdrawals.</WalletWelcome>}
  </div>;
}
