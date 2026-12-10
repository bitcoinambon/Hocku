import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { explorerTransaction, isResourceId, resolveDeployment } from "../../chain/manifest";
import { formatGnot } from "../../chain/rpc";
import { TransactionStatus } from "../../components/TransactionStatus";
import { WalletStatus } from "../../components/WalletStatus";
import { ActionLink, Button, Card } from "../../components/ui";
import { PageHeading } from "../../routes/PageHeading";
import { usePayment } from "../../routes/usePayment";
import { StrategyMode } from "../reserve/BalanceCards";
import { CreditBadge, InvoiceSplit, InvoiceStatus, receiptPath, ShareLink } from "./InvoiceDetails";
import { invoiceRpc } from "./useInvoiceWrite";

export function Payment() {
  const { deployment, invoiceId } = useParams();
  const payment = usePayment(deployment, invoiceId);
  const invoice = payment.view.status === "ready" ? payment.view.invoice : undefined;
  return <div className="public-view">
    <PageHeading title="Pay invoice" description="Review the invoice before sending test funds." />
    <Card title={invoice ? formatGnot(invoice.amount) : "Invoice status"}>
      {invoice ? <>
        <div className="actions"><InvoiceStatus status={invoice.status} /><CreditBadge credit={invoice.credit} /></div>
        <dl className="detail-list invoice-details">
          <div><dt>Payee</dt><dd>{invoice.payee}</dd></div>
          <div><dt>Network</dt><dd>Onyx testnet</dd></div>
        </dl>
        <InvoiceSplit amount={invoice.amount} bps={invoice.reserveBps} credit={invoice.credit} />
        {invoice.credit?.financed && <p className="fine-print">The freelancer received an advance from the Hocku Credit pool.
          This payment repays the pool; the reserve share is released to the freelancer.</p>}
      </> : <p role="status">{payment.view.status === "checking" ? "Checking invoice…" :
        payment.view.status === "missing" ? "Invoice not found." : "This page cannot verify the invoice yet."}</p>}
      <p>Payment details are public on Onyx.</p>
      <WalletStatus />
      {payment.attempt && <TransactionStatus status={payment.attempt.status} />}
      {payment.error && <p role="alert">{payment.error}</p>}
      <div className="actions">
        {(invoice?.status === "paid" || payment.attempt?.status === "confirmed") && invoice && deployment
          ? <ActionLink to={receiptPath(deployment, invoice)} variant="primary">View receipt</ActionLink>
          : <Button disabled={!invoice || invoice.status !== "open" || !payment.canSign}
            onClick={() => { void payment.pay(); }}>Pay invoice</Button>}
        {(payment.attempt?.status === "unknown" || payment.attempt?.status === "pending" || payment.error) &&
          <Button disabled={payment.busy} variant="tertiary" onClick={payment.check}>Check transaction</Button>}
      </div>
    </Card>
  </div>;
}

export function Receipt() {
  const { deployment: key, invoiceId } = useParams();
  return <ReceiptDetails key={`${key}:${invoiceId}`} deploymentKey={key} id={invoiceId} />;
}

function ReceiptDetails({ deploymentKey, id }: { deploymentKey?: string; id?: string }) {
  const deployment = resolveDeployment(deploymentKey);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ receipt: Awaited<ReturnType<typeof invoiceRpc.readPublicReceipt>>; explorer?: string }>();
  useEffect(() => {
    if (!deployment || !isResourceId(id)) return;
    let ignore = false;
    void invoiceRpc.readPublicReceipt(deployment, id).then((receipt) => {
      if (!ignore) setState({ receipt, explorer: receipt ? explorerTransaction(deployment, receipt.hash) : undefined });
    }).catch(() => { if (!ignore) setState({ receipt: null }); });
    return () => { ignore = true; };
  }, [deployment, id, retry]);

  const unavailable = !deployment || !isResourceId(id) || state?.receipt === null;
  const verified = state?.receipt;
  const invoice = verified?.invoice;
  const payment = invoice?.payment;
  return <div className="public-view">
    <PageHeading title="Payment receipt" description="Receipts appear after the payment is confirmed." />
    <Card title={payment && invoice ? formatGnot(invoice.amount) : "Receipt status"}>
      {payment && invoice && verified && deployment ? <>
        <div className="actions"><TransactionStatus status="confirmed" />
          <CreditBadge credit={invoice.credit} /></div>
        {(deployment.strategyMode === "simulation" || deployment.strategyMode === "hocku-credit") &&
          <StrategyMode deployment={deployment} />}
        <dl className="detail-list invoice-details">
          <div><dt>Invoice ID</dt><dd>{invoice.id}</dd></div>
          <div><dt>Payee</dt><dd>{invoice.payee}</dd></div>
          {payment.financed ? <>
            <div><dt>Advance paid earlier</dt><dd>{formatGnot(payment.advance)}</dd></div>
            <div><dt>Pool proceeds on repayment</dt><dd>{formatGnot(payment.poolProceeds)}</dd></div>
            <div><dt>Reserve released to freelancer</dt><dd>{formatGnot(payment.reserve)}</dd></div>
          </> : <>
            <div><dt>To freelancer wallet</dt><dd>{formatGnot(payment.spendable)}</dd></div>
            <div><dt>To reserve</dt><dd>{formatGnot(payment.reserve)}</dd></div>
          </>}
          <div><dt>Network</dt><dd>Onyx testnet</dd></div>
          <div><dt>Transaction hash</dt><dd>{verified.hash}</dd></div>
        </dl>
        {payment.financed && <p className="fine-print">The client repaid the Hocku Credit pool. The freelancer received
          the advance earlier; the reserve share was released on payment.</p>}
        {state.explorer && <a className="button button--tertiary" href={state.explorer}
          target="_blank" rel="noopener noreferrer">View in explorer</a>}
        <ShareLink path={receiptPath(deployment.key, invoice)} title="Receipt link" />
      </> : <>
        <p role="status">{unavailable ? "No confirmed payment is available to display." : "Checking for a confirmed payment…"}</p>
        {unavailable && deployment && isResourceId(id) && <Button variant="tertiary"
          onClick={() => { setState(undefined); setRetry(retry + 1); }}>Check receipt</Button>}
      </>}
    </Card>
  </div>;
}
