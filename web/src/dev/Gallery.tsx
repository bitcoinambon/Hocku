import { useRef, useState } from "react";
import { Badge, Button, Card, Field } from "../components/ui";
import { TransactionStatus } from "../components/TransactionStatus";
import { PageHeading } from "../routes/PageHeading";

export default function Gallery() {
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  return <>
    <PageHeading title="Component gallery" description="Development examples for Hocku’s shared interface." />
    <div className="owner-grid">
      <Card title="Actions">
        <div className="actions">
          <Button onClick={() => setFeedback("Primary action selected.")}>Primary</Button>
          <Button variant="secondary" onClick={() => setFeedback("Secondary action selected.")}>Secondary</Button>
          <Button variant="tertiary" onClick={() => setFeedback("Tertiary action selected.")}>Tertiary</Button>
          <Button disabled>Disabled</Button>
        </div>
        <p role="status">{feedback}</p>
      </Card>
      <Card title="Transaction states">
        <div className="actions">
          <Badge>Loading</Badge><Badge>Empty</Badge><Badge tone="negative">Wrong network</Badge>
          <TransactionStatus status="signing" /><TransactionStatus status="pending" />
          <TransactionStatus status="unknown" /><TransactionStatus status="confirmed" />
          <TransactionStatus status="rejected" />
        </div>
      </Card>
      <Card title="Input and feedback">
        <form className="stack" noValidate onSubmit={(event) => {
          event.preventDefault();
          const input = event.currentTarget.elements.namedItem("amount");
          if (!(input instanceof HTMLInputElement)) return;
          const invalid = !/^\d+(?:\.\d{1,6})?$/.test(input.value) || /^0+(?:\.0+)?$/.test(input.value);
          setError(invalid ? "Enter a positive amount with up to six decimal places." : "");
          setFeedback(invalid ? "" : "Example amount accepted.");
          if (invalid) input.focus();
        }}>
          <Field label="Amount (GNOT)" name="amount" inputMode="decimal" hint="Test amount for visual review." error={error} />
          {error && <p className="visually-hidden" role="alert">{error}</p>}
          <Button type="submit">Check amount</Button>
        </form>
      </Card>
      <Card title="Dialog">
        <button ref={opener} type="button" className="button button--tertiary"
          onClick={() => dialog.current?.showModal()}>Open dialog</button>
        <dialog ref={dialog} className="dialog" aria-labelledby="dialog-title" onClose={() => opener.current?.focus()}>
          <h2 id="dialog-title">Confirm an action</h2>
          <p>This example does not submit a transaction.</p>
          <form method="dialog"><Button type="submit" variant="secondary">Close dialog</Button></form>
        </dialog>
      </Card>
    </div>
  </>;
}
