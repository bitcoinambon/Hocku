import { ActionLink, Card } from "../components/ui";
import { InvoiceManager } from "../features/invoices/OwnerInvoices";
import { DashboardBalances } from "../features/reserve/ReservePage";
import { PageHeading } from "./PageHeading";
import { useWallet } from "../wallet/context";
import { WalletWelcome } from "../components/WalletWelcome";

export function Dashboard() {
  const { state } = useWallet();
  return <>
    <PageHeading title="Dashboard" description="Manage your payments and see what you’ve set aside." />
    {state.status === "connected" ? <><DashboardBalances /><InvoiceManager /></> :
      <WalletWelcome>Every GNOT payment lands in two pockets: one to spend and one to set aside.</WalletWelcome>}
    <Card title="Simulation demo">
      <p>View a confirmed payment from the Onyx Simulation deployment. No wallet is needed.</p>
      <ActionLink to="/receipt/onyx-sim/6c52db3a46d2d6e643bcc64f9779b96bd35e4b430edbda0858ddd8ee6ac1ff73">
        View Simulation receipt
      </ActionLink>
    </Card>
  </>;
}

export function NotFound() {
  return <div className="public-view">
    <PageHeading title="Page not found" description="Check the address or return to your workspace." />
    <ActionLink to="/app" variant="primary">Back to dashboard</ActionLink>
  </div>;
}
