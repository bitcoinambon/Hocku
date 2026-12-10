import { useEffect, useId, useState } from "react";
import { Badge, Button } from "../../components/ui";
import { formatGnot, type InvoiceCredit, type InvoiceView } from "../../chain/rpc";
import { formatRate, splitInvoice } from "./amounts";

export function InvoiceStatus({ status }: { status: InvoiceView["status"] }) {
  const labels = { open: "Open", paid: "Paid", canceled: "Canceled", expired: "Expired", defaulted: "Defaulted" };
  return <Badge tone={status === "paid" ? "positive" : status === "defaulted" ? "negative"
    : status === "expired" ? "warning" : "neutral"}>{labels[status]}</Badge>;
}

export function CreditBadge({ credit }: { credit?: InvoiceCredit }) {
  return credit?.financed ? <Badge tone="positive">Hocku Credit</Badge> : null;
}

export function InvoiceSplit({ amount, bps, credit }: { amount: string; bps: number; credit?: InvoiceCredit }) {
  const split = splitInvoice(amount, bps);
  const financed = credit?.financed === true;
  return <dl className="detail-list">
    <div><dt>{financed ? "Advance paid earlier" : "To freelancer wallet"}</dt>
      <dd>{financed && credit ? formatGnot(credit.advance) : formatGnot(split.spendable)}</dd></div>
    <div><dt>{financed ? "To credit pool on payment" : `To reserve (${formatRate(bps)})`}</dt>
      <dd>{financed ? formatGnot(split.spendable) : formatGnot(split.reserve)}</dd></div>
    {financed && <div><dt>Reserve released to freelancer</dt><dd>{formatGnot(split.reserve)}</dd></div>}
  </dl>;
}

export function ShareLink({ path, title, qr = false }: { path: string; title: string; qr?: boolean }) {
  const id = useId();
  const url = new URL(path, window.location.origin).href;
  const [feedback, setFeedback] = useState("");
  const [image, setImage] = useState<{ url: string; data: string }>();
  useEffect(() => {
    if (!qr) return;
    let canceled = false;
    void import("qrcode").then(({ toDataURL }) => toDataURL(url, { width: 148, margin: 2 })).then((data) => {
      if (!canceled) setImage({ url, data });
    }).catch(() => { /* The text link stays available without a QR code. */ });
    return () => { canceled = true; };
  }, [url, qr]);
  return <div className="share-link stack">
    <label htmlFor={id}>{title}</label>
    <input id={id} readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
    <div className="actions">
      <Button variant="tertiary" onClick={async () => {
        try { await navigator.clipboard.writeText(url); setFeedback("Link copied."); }
        catch { setFeedback("Copy unavailable. Select the link and copy it manually."); }
      }}>Copy link</Button>
      {typeof navigator.share === "function" && <Button variant="tertiary" onClick={async () => {
        try { await navigator.share({ title, url }); }
        catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setFeedback("Sharing unavailable. Copy the link instead."); }
      }}>Share</Button>}
    </div>
    {image?.url === url && <img src={image.data} width="148" height="148" alt="QR code for this payment link" />}
    {feedback && <p role="status">{feedback}</p>}
  </div>;
}

export function paymentPath(deployment: string, invoice: InvoiceView) {
  return `/pay/${encodeURIComponent(deployment)}/${encodeURIComponent(invoice.id)}`;
}

export function receiptPath(deployment: string, invoice: InvoiceView) {
  return `/receipt/${encodeURIComponent(deployment)}/${encodeURIComponent(invoice.id)}`;
}
