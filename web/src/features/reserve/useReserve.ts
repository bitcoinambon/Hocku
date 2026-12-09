import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { defaultDeployment, type Deployment } from "../../chain/manifest";
import { OnyxRpc, type ReserveSnapshot } from "../../chain/rpc";
import { browserTransactions, type Attempt } from "../../chain/transactions";
import { useWallet } from "../../wallet/context";
import { reserveIntent, reserveResource, type ReserveMethod } from "./intent";

const rpc = new OnyxRpc();

type ReadState = { key: string; snapshot?: ReserveSnapshot; error?: string; busy: boolean };

export function useReserve() {
  const deployment = defaultDeployment();
  const { state } = useWallet();
  const owner = state.status === "connected" ? state.identity.address : undefined;
  const key = deployment && owner ? `${deployment.key}:${owner}` : undefined;
  const [stored, setStored] = useState<ReadState>();
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload((value) => value + 1), []);
  const data = key && stored?.key === key ? stored : undefined;
  useEffect(() => {
    if (!key || !deployment || !owner) return;
    let ignore = false;
    setStored((previous) => ({ key, busy: true, snapshot: previous?.key === key ? previous.snapshot : undefined }));
    void rpc.readReserve(deployment, owner).then(
      (snapshot) => { if (!ignore) setStored({ key, snapshot, busy: false }); },
      () => { if (!ignore) setStored({ key, busy: false, error: "Balances are unavailable." }); },
    );
    return () => { ignore = true; };
  }, [key, owner, deployment, reload]);
  return { deployment, owner, snapshot: data?.snapshot, error: data?.error, refresh,
    busy: Boolean(key && (!data || data.busy)),
    message: !owner ? "Connect Adena on Onyx to view your balances."
      : !deployment ? "The Onyx deployment is unavailable." : data?.error };
}

type WriteState = { key: string; attempt?: Attempt; busy?: boolean; error?: string };

export function useReserveWrite(deployment: Deployment | undefined, method: ReserveMethod, snapshot: ReserveSnapshot | undefined, refresh: () => void) {
  const { state, isCurrent } = useWallet();
  const identity = state.status === "connected" ? state.identity : undefined;
  const owner = identity?.address;
  const deploymentKey = deployment?.key;
  const key = owner && deploymentKey ? `${deploymentKey}:${owner}:${method}` : undefined;
  const resourceId = reserveResource(method, snapshot);
  const active = useRef(key);
  useLayoutEffect(() => { active.current = key; return () => { active.current = undefined; }; }, [key]);
  const [stored, setStored] = useState<WriteState>();
  const current = stored?.key === key ? stored : undefined;

  const check = useCallback(async () => {
    if (!key || !owner || !deploymentKey) return;
    try {
      const service = browserTransactions(rpc);
      const previous = service.restorePrevious({ deploymentKey, owner, method, resourceId });
      if (active.current !== key) return;
      setStored({ key, busy: Boolean(previous), attempt: previous });
      if (!previous) { refresh(); return; }
      const attempt = await service.reconcile(previous, (value, entry) => rpc.readOperationProof(value, entry));
      if (active.current === key) {
        setStored({ key, attempt });
        if (attempt?.status === "confirmed") refresh();
      }
    } catch {
      if (active.current === key) setStored({ key, error: "The previous transaction could not be checked." });
    }
  }, [key, owner, deploymentKey, method, resourceId, refresh]);

  useEffect(() => {
    if (!key || !owner || !deploymentKey) return;
    try {
      if (browserTransactions(rpc).restorePrevious({ deploymentKey, owner, method, resourceId })) void check();
    } catch { void check(); }
  }, [key, owner, deploymentKey, method, resourceId, check]);

  async function submit(amount: string, minimum: string) {
    if (!key || !owner || !deployment || !identity || !snapshot || !window.adena || current?.busy) return;
    const wallet = window.adena;
    setStored({ key, busy: true, attempt: current?.attempt });
    try {
      const reviewed = reserveIntent(method, snapshot, amount, minimum, Date.now());
      const latest = await rpc.readReserve(deployment, owner);
      const fresh = reserveIntent(method, latest, amount, minimum, Date.now());
      if (fresh.resourceId !== reviewed.resourceId ||
          (method === "SweepEarnings" && latest.quote.netUgnot !== snapshot.quote.netUgnot) ||
          (method !== "WithdrawGoal" && method !== "WithdrawIdle" && BigInt(latest.height) > BigInt(reviewed.args.at(-1)!))) {
        refresh();
        throw new Error("The strategy state changed. Review the refreshed balances.");
      }
      if (active.current !== key || !isCurrent(identity)) throw new Error("Wallet changed. Review the operation again.");
      const service = browserTransactions(rpc);
      if (current?.attempt?.status === "confirmed") await service.startNext(current.attempt);
      const attempt = await service.submit({ deploymentKey: deployment.key, owner, method, resourceId: reviewed.resourceId },
        { args: reviewed.args, attachedUgnot: "0" }, wallet, identity,
        () => active.current === key && isCurrent(identity),
        (value) => { if (active.current === key) setStored({ key, busy: true, attempt: value }); });
      if (active.current !== key) return;
      setStored({ key, attempt });
      if (attempt.status === "pending" || attempt.status === "unknown") await check();
    } catch (error) {
      if (active.current === key) setStored({ key, attempt: current?.attempt,
        error: error instanceof Error ? error.message : "The transaction could not start." });
    }
  }

  const status = current?.attempt?.status;
  return { current, submit, check,
    canSubmit: Boolean(key && snapshot && !current?.error && !current?.busy && (!status || status === "rejected" || status === "confirmed")) };
}
