import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isResourceId, resolveDeployment } from "../chain/manifest";
import { OnyxRpc, type InvoiceView } from "../chain/rpc";
import { browserTransactions, type Attempt, type Operation } from "../chain/transactions";
import { useWallet } from "../wallet/context";

const rpc = new OnyxRpc();
type InvoiceState = { status: "checking" | "missing" | "unavailable" } | { status: "ready"; invoice: InvoiceView };

export function usePayment(deploymentKey: string | undefined, invoiceId: string | undefined) {
  const deployment = resolveDeployment(deploymentKey);
  const resourceId = isResourceId(invoiceId) ? invoiceId : undefined;
  const { state: wallet, isCurrent } = useWallet();
  const identity = wallet.status === "connected" ? wallet.identity : undefined;
  const operation = deployment && resourceId && identity
    ? { deploymentKey: deployment.key, owner: identity.address, method: "PayInvoice", resourceId } : undefined;
  const actor = operation ? `${operation.deploymentKey}:${operation.resourceId}:${operation.owner}` : undefined;
  const route = `${deploymentKey ?? ""}/${invoiceId ?? ""}`;
  const active = useRef<string | undefined>(actor);
  useLayoutEffect(() => { active.current = actor; return () => { active.current = undefined; }; }, [actor]);
  const [invoice, setInvoice] = useState<{ route: string; view: InvoiceState }>();
  const [activity, setActivity] = useState<{ actor: string; attempt?: Attempt; busy?: boolean; error?: string }>();
  const current = activity?.actor === actor ? activity : undefined;

  useEffect(() => {
    if (!deployment || !resourceId) return;
    let ignore = false;
    void rpc.readInvoice(deployment, resourceId).then((value) => {
      if (!ignore) setInvoice({ route, view: value ? { status: "ready", invoice: value } : { status: "missing" } });
    }, () => {
      if (!ignore) setInvoice({ route, view: { status: "unavailable" } });
    });
    return () => { ignore = true; };
  }, [deployment, resourceId, route]);

  async function reconcile(scope: Operation, key: string) {
    try {
      const transactions = browserTransactions(rpc);
      const attempt = transactions.restore(scope);
      if (active.current !== key) return;
      if (!attempt) { setActivity(undefined); return; }
      setActivity({ actor: key, attempt, busy: true });
      const proof = await transactions.reconcile(scope, (previous, entry) => rpc.readOperationProof(previous, entry));
      if (active.current === key) {
        setActivity({ actor: key, attempt: proof });
        if (deployment && resourceId && proof?.status !== "rejected") {
          const latest = await rpc.readInvoice(deployment, resourceId);
          if (active.current === key) setInvoice({ route, view: latest ? { status: "ready", invoice: latest } : { status: "missing" } });
        }
      }
    } catch {
      if (active.current === key) setActivity({ actor: key, error: "The previous transaction could not be checked." });
    }
  }

  useEffect(() => {
    if (deployment && resourceId && identity && actor) {
      void reconcile({ deploymentKey: deployment.key, owner: identity.address, method: "PayInvoice", resourceId }, actor);
    }
  }, [actor, deployment, resourceId, identity]);

  const view: InvoiceState = !deployment || !resourceId ? { status: "unavailable" } :
    invoice?.route === route ? invoice.view : { status: "checking" };

  const pay = async () => {
    if (!operation || !actor || !identity || !deployment || !window.adena || !resourceId ||
        view.status !== "ready" || view.invoice.status !== "open" || current?.busy) return;
    const extension = window.adena;
    setActivity({ actor, busy: true, attempt: current?.attempt });
    try {
      const latest = await rpc.readInvoice(deployment, resourceId);
      if (!latest || latest.status !== "open" || latest.amount !== view.invoice.amount ||
          latest.payee !== view.invoice.payee || latest.reserveBps !== view.invoice.reserveBps) {
        setInvoice({ route, view: latest ? { status: "ready", invoice: latest } : { status: "missing" } });
        throw new Error("Invoice details changed. Review the current invoice.");
      }
      const result = await browserTransactions(rpc).submit(operation,
        { args: [resourceId], attachedUgnot: latest.amount }, extension, identity,
        () => active.current === actor && isCurrent(identity),
        (attempt) => { if (active.current === actor) setActivity({ actor, attempt, busy: true }); });
      if (active.current !== actor) return;
      setActivity({ actor, attempt: result });
      if (result.status === "pending" || result.status === "unknown") await reconcile(operation, actor);
    } catch (error) {
      if (active.current === actor) setActivity({
        actor, attempt: current?.attempt,
        error: error instanceof Error ? error.message : "Payment could not be started.",
      });
    }
  };

  return {
    view, attempt: current?.attempt, error: current?.error, busy: current?.busy,
    canSign: Boolean(identity && !current?.busy && !current?.error && (!current?.attempt || current.attempt.status === "rejected")),
    pay,
    check: () => { if (operation && actor) void reconcile(operation, actor); },
  };
}
