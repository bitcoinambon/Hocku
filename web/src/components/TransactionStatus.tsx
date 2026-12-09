import type { Attempt } from "../chain/transactions";
import { Badge } from "./ui";

const statusLabels = {
  signing: ["warning", "Awaiting wallet approval"],
  pending: ["warning", "Pending confirmation"],
  unknown: ["warning", "Status unknown. Check the transaction before retrying."],
  rejected: ["negative", "Transaction rejected"],
  confirmed: ["positive", "Transaction confirmed"],
} as const;

export function TransactionStatus({ status }: { status: Attempt["status"] }) {
  const [tone, label] = statusLabels[status];
  return <div role="status"><Badge tone={tone}>{label}</Badge></div>;
}
