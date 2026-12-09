import { ugnot } from "../../chain/rpc.ts";

export function decimalUnits(text: string, precision: number): string | undefined {
  const value = text.trim();
  if (!new RegExp(`^\\d{1,19}(?:\\.\\d{1,${precision}})?$`).test(value)) return;
  const [whole, fraction = ""] = value.split(".");
  const units = (BigInt(whole) * 10n ** BigInt(precision) + BigInt(fraction.padEnd(precision, "0"))).toString();
  try { ugnot(units); return units; } catch { return; }
}

export function parseInvoice(amount: string, rate: string, expiry: string) {
  const native = decimalUnits(amount, 6);
  const bps = decimalUnits(rate, 2);
  const height = expiry.trim() || "0";
  const errors = {
    amount: !native || native === "0" ? "Enter a positive GNOT amount with up to six decimal places." : undefined,
    rate: !bps || BigInt(bps) > 10_000n ? "Enter a percentage from 0 to 100 with up to two decimal places." : undefined,
    expiry: undefined as string | undefined,
  };
  try { ugnot(height); } catch { errors.expiry = "Enter a positive block height, or leave this blank."; }
  return {
    errors,
    value: native && bps && !errors.amount && !errors.rate && !errors.expiry
      ? { amount: native, bps: Number(bps), height } : undefined,
  };
}

export function splitInvoice(amount: string, reserveBps: number) {
  const total = ugnot(amount);
  const reserve = total * BigInt(reserveBps) / 10_000n;
  return { reserve: reserve.toString(), spendable: (total - reserve).toString() };
}

export function formatRate(bps: number): string {
  const fraction = String(bps % 100).padStart(2, "0").replace(/0+$/, "");
  return `${Math.floor(bps / 100)}${fraction ? `.${fraction}` : ""}%`;
}
