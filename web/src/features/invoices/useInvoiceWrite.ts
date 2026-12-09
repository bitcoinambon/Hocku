import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Deployment } from "../../chain/manifest";
import { OnyxRpc } from "../../chain/rpc";
import { browserTransactions, type Attempt, type Operation } from "../../chain/transactions";
import { useWallet } from "../../wallet/context";

export const invoiceRpc = new OnyxRpc();
interface Activity { key: string; busy?: boolean; attempt?: Attempt; error?: string }

export function useInvoiceWrite(deployment: Deployment | undefined, method: "CreateInvoice" | "CancelInvoice", resourceId: string) {
  const { state, isCurrent } = useWallet();
  const identity = state.status === "connected" ? state.identity : undefined;
  const owner = identity?.address;
  const deploymentKey = deployment?.key;
  const key = owner && deploymentKey ? `${deploymentKey}:${owner}:${method}:${resourceId}` : undefined;
  const active = useRef(key);
  useLayoutEffect(() => { active.current = key; return () => { active.current = undefined; }; }, [key]);
  const [activity, setActivity] = useState<Activity>();
  const current = activity?.key === key ? activity : undefined;

  const operation: Operation | undefined = owner && deploymentKey ? { owner, deploymentKey, method, resourceId } : undefined;
  const check = useCallback(async () => {
    if (!owner || !deploymentKey || !key) return;
    const scope = { owner, deploymentKey, method, resourceId };
    try {
      const tx = browserTransactions(invoiceRpc);
      const previous = tx.restore(scope);
      if (active.current !== key) return;
      setActivity({ key, attempt: previous, busy: Boolean(previous) });
      if (!previous) return;
      const attempt = await tx.reconcile(scope, (value, entry) => invoiceRpc.readOperationProof(value, entry));
      if (active.current === key) setActivity({ key, attempt });
    } catch {
      if (active.current === key) setActivity({ key, error: "The previous transaction could not be checked." });
    }
  }, [owner, deploymentKey, key, method, resourceId]);

  useEffect(() => { void check(); }, [check]);

  async function submit(args: string[], validate?: () => Promise<void>) {
    if (!key || !operation || !identity || !window.adena || current?.busy) return;
    const extension = window.adena;
    setActivity({ key, busy: true, attempt: current?.attempt });
    try {
      await validate?.();
      const attempt = await browserTransactions(invoiceRpc).submit(operation, { args, attachedUgnot: "0" },
        extension, identity, () => active.current === key && isCurrent(identity),
        (value) => { if (active.current === key) setActivity({ key, busy: true, attempt: value }); });
      if (active.current !== key) return;
      setActivity({ key, attempt });
      if (attempt.status === "pending" || attempt.status === "unknown") await check();
    } catch (error) {
      if (active.current === key) setActivity({ key, attempt: current?.attempt,
        error: error instanceof Error ? error.message : "The transaction could not start." });
    }
  }

  return { current, check, submit, owner, key,
    canSubmit: Boolean(key && !current?.busy && !current?.error && (!current?.attempt || current.attempt.status === "rejected")) };
}
