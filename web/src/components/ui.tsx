import { useId, type ButtonHTMLAttributes, type ComponentPropsWithRef, type ReactNode } from "react";
import { Link } from "react-router-dom";

type Variant = "primary" | "secondary" | "tertiary";
type Tone = "neutral" | "positive" | "warning" | "negative";

export function Button({ variant = "primary", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button {...props} type={type} className={`button button--${variant}`} />;
}

export function ActionLink({ to, variant = "secondary", children }: { to: string; variant?: Variant; children: ReactNode }) {
  return <Link to={to} className={`button button--${variant}`}>{children}</Link>;
}

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section className="card" aria-labelledby={id}><h2 id={id}>{title}</h2>{children}</section>;
}

export function Field({ label, hint, error, ...props }: ComponentPropsWithRef<"input"> & { label: string; hint?: string; error?: string }) {
  const generatedId = useId();
  const id = props.id ?? generatedId;
  const messageId = `${id}-message`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input {...props} id={id} aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? messageId : undefined} />
      {(error || hint) && <p id={messageId} className={error ? "field-error" : "fine-print"}>{error ?? hint}</p>}
    </div>
  );
}
