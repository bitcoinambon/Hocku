import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { defaultDeployment, type Deployment } from "../../chain/manifest";
import { formatGnot, type InvoiceView } from "../../chain/rpc";
import { browserTransactions } from "../../chain/transactions";
import { TransactionStatus } from "../../components/TransactionStatus";
import { Button, Card, Field } from "../../components/ui";
import { useWallet } from "../../wallet/context";
import { WalletWelcome } from "../../components/WalletWelcome";
import { PageHeading } from "../../routes/PageHeading";
import { formatRate, parseInvoice } from "./amounts";
import { CreditBadge, InvoiceSplit, InvoiceStatus, paymentPath, receiptPath, ShareLink } from "./InvoiceDetails";
import { invoiceRpc, useInvoiceWrite } from "./useInvoiceWrite";

const PAGE = 10;

function InvoiceRow({ invoice, deployment, refresh }: { invoice: InvoiceView; deployment: Deployment; refresh: () => void }) {
  const cancellation = useInvoiceWrite(deployment, "CancelInvoice", invoice.id);
  const [review, setReview] = useState(false);
  const attempt = cancellation.current?.attempt;
  return <li className="invoice-row">
    <div><strong>{formatGnot(invoice.amount)}</strong><p className="fine-print">{formatRate(invoice.reserveBps)} to reserve</p></div>
    <div className="actions"><InvoiceStatus status={invoice.status} /><CreditBadge credit={invoice.credit} /></div>
    <div className="actions">
      <Link className="button button--tertiary" to={invoice.status === "paid" ? receiptPath(deployment.key, invoice) : paymentPath(deployment.key, invoice)}>
        {invoice.status === "paid" ? "View receipt" : "Open payment link"}
      </Link>
      {invoice.status === "open" && !invoice.credit?.financed && !review &&
        <Button variant="secondary" disabled={!cancellation.canSubmit}
          onClick={() => setReview(true)}>Cancel invoice</Button>}
    </div>
    {review && invoice.status === "open" && <div className="invoice-row-feedback stack">
      <p>This closes the payment link. Continue?</p>
      <div className="actions">
        <Button variant="tertiary" onClick={() => setReview(false)}>Keep invoice</Button>
        <Button disabled={!cancellation.canSubmit} onClick={async () => {
          setReview(false);
          await cancellation.submit([invoice.id], async () => {
            const latest = await invoiceRpc.readInvoice(deployment, invoice.id);
            if (!latest || latest.status !== "open" || latest.payee !== cancellation.owner ||
                latest.credit?.financed) {
              throw new Error("The invoice is no longer open.");
            }
          });
          refresh();
        }}>Confirm cancellation</Button>
      </div>
    </div>}
    {(attempt || cancellation.current?.error) && <div className="invoice-row-feedback stack">
      {attempt && <TransactionStatus status={attempt.status} />}
      {cancellation.current?.error && <p role="alert">{cancellation.current.error}</p>}
      {(attempt?.status === "pending" || attempt?.status === "unknown" || cancellation.current?.error) &&
        <Button variant="tertiary" disabled={cancellation.current?.busy} onClick={async () => {
          await cancellation.check(); refresh();
        }}>Check cancellation</Button>}
    </div>}
  </li>;
}

function OwnerList({ owner, deployment }: { owner: string; deployment: Deployment }) {
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [page, setPage] = useState<{ offset: number; invoices?: InvoiceView[] }>();
  const current = page?.offset === offset ? page : undefined;
  const refresh = () => setReload((value) => value + 1);
  useEffect(() => {
    let ignore = false;
    void invoiceRpc.readOwnerInvoices(deployment, owner, offset, PAGE).then(
      (invoices) => { if (!ignore) setPage({ offset, invoices }); },
      () => { if (!ignore) setPage({ offset }); },
    );
    return () => { ignore = true; };
  }, [owner, deployment, offset, reload]);
  if (!current) return <p role="status">Loading invoices…</p>;
  if (!current.invoices) return <><p role="alert">Invoices are unavailable.</p><Button variant="tertiary" onClick={refresh}>Try again</Button></>;
  return <>
    {current.invoices.length ? <ul className="invoice-list" aria-label="Your invoices">
      {current.invoices.map((invoice) => <InvoiceRow key={invoice.id} invoice={invoice} deployment={deployment} refresh={refresh} />)}
    </ul> : <p role="status">{offset === 0 ? "No invoices yet." : "No more invoices on this page."}</p>}
    {(offset > 0 || current.invoices.length === PAGE) && <div className="actions">
      <Button variant="tertiary" disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>Previous</Button>
      <Button variant="tertiary" disabled={current.invoices.length < PAGE} onClick={() => setOffset(offset + PAGE)}>Next</Button>
    </div>}
  </>;
}

export function InvoiceManager() {
  const deployment = defaultDeployment();
  const { state } = useWallet();
  return <Card title="Invoices">
    {state.status !== "connected" ? <p>Connect Adena on Onyx to manage your invoices.</p>
      : !deployment ? <p role="status">Invoice deployment is unavailable.</p>
      : <OwnerList key={`${deployment.key}:${state.identity.address}`} owner={state.identity.address} deployment={deployment} />}
  </Card>;
}

export function NewInvoice() {
  const { state } = useWallet();
  const deployment = defaultDeployment();
  const write = useInvoiceWrite(deployment, "CreateInvoice", "new");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("20");
  const [expiry, setExpiry] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [expiryError, setExpiryError] = useState("");
  const [reload, setReload] = useState(0);
  const [created, setCreated] = useState<{ memo: string; invoice: InvoiceView | null }>();
  const amountField = useRef<HTMLInputElement>(null);
  const rateField = useRef<HTMLInputElement>(null);
  const expiryField = useRef<HTMLInputElement>(null);
  const normalized = parseInvoice(amount, rate, expiry);
  const attempt = write.current?.attempt;
  const verified = attempt?.status === "confirmed" && created?.memo === attempt.memo ? created : undefined;

  useEffect(() => {
    if (!deployment || attempt?.status !== "confirmed") return;
    let ignore = false;
    void invoiceRpc.createdInvoice(deployment, attempt).then(
      (invoice) => { if (!ignore) setCreated({ memo: attempt.memo, invoice }); },
      () => { if (!ignore) setCreated({ memo: attempt.memo, invoice: null }); },
    );
    return () => { ignore = true; };
  }, [deployment, attempt, reload]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (!normalized.value) {
      (normalized.errors.amount ? amountField : normalized.errors.rate ? rateField : expiryField).current?.focus();
      return;
    }
    const value = normalized.value;
    await write.submit([value.amount, String(value.bps), value.height], async () => {
      if (value.height !== "0" && BigInt(value.height) <= BigInt(await invoiceRpc.height())) {
        setExpiryError("Choose an expiry height above the current Onyx block.");
        expiryField.current?.focus();
        throw new Error("The expiry height has passed.");
      }
    });
  }

  return <div className="owner-workspace">
    <PageHeading title="New invoice" description="Set the payment amount and reserve percentage." />
    {state.status === "connected" ? <div className="workspace-cards">
      <Card title={verified?.invoice ? "Invoice created" : "Invoice details"}>
        {verified?.invoice && deployment && attempt ? <>
          <TransactionStatus status="confirmed" />
          <ShareLink path={paymentPath(deployment.key, verified.invoice)} title="Payment link" qr />
          <Button variant="secondary" onClick={async () => {
            try {
              await browserTransactions(invoiceRpc).startNewInvoice(attempt);
              setCreated(undefined); setSubmitted(false); setAmount(""); setExpiry(""); setRate("20");
              await write.check();
            } catch { void write.check(); }
          }}>Create another invoice</Button>
        </> : <>
          <form className="stack" noValidate onSubmit={create}>
            <Field ref={amountField} label="Amount (GNOT)" inputMode="decimal" placeholder="100.00"
              value={amount} onChange={(event) => setAmount(event.target.value)} error={submitted ? normalized.errors.amount : undefined} />
            <Field ref={rateField} label="Reserve percentage" inputMode="decimal" placeholder="20"
              value={rate} onChange={(event) => setRate(event.target.value)} error={submitted ? normalized.errors.rate : undefined} />
            <Field ref={expiryField} label="Expiry block (optional)" inputMode="numeric" hint="Leave blank for no expiry."
              value={expiry} onChange={(event) => { setExpiry(event.target.value); setExpiryError(""); }}
              error={expiryError || (submitted ? normalized.errors.expiry : undefined)} />
            {!deployment ? <p>Invoice deployment is unavailable.</p> : !write.owner && <p>Connect Adena on Onyx to create an invoice.</p>}
            <Button type="submit" disabled={!write.canSubmit}>Create invoice</Button>
          </form>
          {attempt && <TransactionStatus status={attempt.status} />}
          {attempt?.status === "confirmed" && <p role="status">{verified ? "The payment link could not be verified." : "Verifying payment link…"}</p>}
          {write.current?.error && <p role="alert">{write.current.error}</p>}
          {(attempt?.status === "pending" || attempt?.status === "unknown" || write.current?.error) &&
            <Button variant="tertiary" disabled={write.current?.busy} onClick={() => { void write.check(); }}>Check transaction</Button>}
          {verified?.invoice === null && <Button variant="tertiary" onClick={() => setReload(reload + 1)}>Verify payment link</Button>}
        </>}
      </Card>
      <Card title="Split preview">
        {verified?.invoice ? <InvoiceSplit amount={verified.invoice.amount} bps={verified.invoice.reserveBps}
          credit={verified.invoice.credit} />
          : normalized.value ? <InvoiceSplit amount={normalized.value.amount} bps={normalized.value.bps} />
          : <p>Enter an amount and reserve percentage to see the split.</p>}
      </Card>
    </div> : <WalletWelcome>Connect Adena on Onyx to create an invoice and share a payment link.</WalletWelcome>}
  </div>;
}
