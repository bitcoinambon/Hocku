import { ugnot, type ReserveSnapshot } from "../../chain/rpc.ts";
import { decimalUnits } from "../invoices/amounts.ts";

export const QUOTE_BLOCKS = 12n;
export const QUOTE_AGE_MS = 45_000;

export type ReserveMethod = "DeployReserve" | "SweepEarnings" | "ExitStrategy" | "WithdrawIdle" | "WithdrawGoal";
export interface ReserveIntent { resourceId: string; args: string[] }

export function reserveResource(method: ReserveMethod, snapshot?: ReserveSnapshot) {
  if (method === "DeployReserve") return "reserve";
  if (method === "WithdrawIdle") return "idle";
  if (method === "WithdrawGoal") return "goal";
  return snapshot?.account.positionVersion ?? "0";
}

export function reserveIntent(
  method: ReserveMethod, snapshot: ReserveSnapshot, amountText: string, minimumText: string, now: number,
): ReserveIntent {
  const { account, quote } = snapshot;
  const active = account.positionVersion !== "0";
  const cashAction = method === "WithdrawIdle" || method === "WithdrawGoal";
  const resourceId = reserveResource(method, snapshot);
  const balance = method === "WithdrawGoal" ? account.goalBalance : account.idleReserve;
  if (method === "DeployReserve" && active) throw new Error("Exit the active position before deploying more reserve.");
  if ((method === "SweepEarnings" || method === "ExitStrategy") && !active) throw new Error("No active strategy position.");
  if (method === "SweepEarnings" && quote.status !== "available") throw new Error("Earnings quote is unavailable.");
  if (method === "SweepEarnings" && quote.eligible === "0") throw new Error("No eligible earnings to move.");
  const limit = method === "SweepEarnings" ? quote.eligible! : balance;
  const height = BigInt(method === "SweepEarnings" ? quote.height : snapshot.height);
  if (!cashAction && (now - snapshot.observedAt > QUOTE_AGE_MS || BigInt(snapshot.height) > height + QUOTE_BLOCKS)) {
    throw new Error("The quote is stale. Refresh balances before signing.");
  }
  const deadline = (height + QUOTE_BLOCKS).toString();
  const minimum = cashAction ? undefined : decimalUnits(minimumText, 6);
  const amount = decimalUnits(amountText, 6);
  if (method !== "ExitStrategy") {
    if (limit === "0") throw new Error("No funds are available for this action.");
    if (amount === undefined || amount === "0") throw new Error("Enter a positive GNOT amount with up to six decimals.");
    if (ugnot(amount) > ugnot(limit)) throw new Error("The amount exceeds the available balance.");
  }
  if (cashAction && amount !== undefined) return { resourceId, args: [amount] };
  if (minimum === undefined) throw new Error("Enter a minimum in GNOT with up to six decimals.");
  if (method === "ExitStrategy") return { resourceId, args: [minimum, account.positionVersion, deadline] };
  if (amount === undefined || ugnot(minimum) > ugnot(amount) || (method === "DeployReserve" && minimum === "0")) {
    throw new Error(method === "DeployReserve" ? "Minimum value must be positive and no greater than the deposit."
      : "Minimum payout cannot exceed the requested amount.");
  }
  return { resourceId, args: method === "DeployReserve" ? [amount, minimum, deadline]
    : [amount, minimum, account.positionVersion, deadline] };
}
