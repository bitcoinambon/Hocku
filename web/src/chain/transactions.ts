import { isAddress, isResourceId, resolveDeployment, type Deployment } from "./manifest.ts";
import { normalizeHash, OnyxRpc, validHeight } from "./rpc.ts";
import { prepareCall, type Adena, type Call, type WalletIdentity } from "../wallet/adena.ts";

type Status = "signing" | "pending" | "confirmed" | "rejected" | "unknown";
export interface Operation {
  deploymentKey: string;
  owner: string;
  method: string;
  resourceId: string;
}

export interface Attempt extends Operation {
  chainId: string;
  realmPath: string;
  revision: string;
  memo: string;
  submittedAt: number;
  submittedAfterHeight: string;
  status: Status;
  hash?: string;
  height?: string;
  receiptAmount?: string;
}

// The reader must independently attribute a committed operation to the
// attempt, including its memo (or a realm receipt with that unique ID).
// A matching balance delta alone is never sufficient.
export interface OperationProof extends Omit<Attempt, "status" | "submittedAfterHeight" | "submittedAt"> {
  hash: string;
  height: string;
}
type FindOperation = (attempt: Readonly<Attempt>, deployment: Deployment) => Promise<OperationProof | undefined>;
type Exclusive = <T>(key: string, work: () => Promise<T>) => Promise<T>;

function isOutstanding(attempt: Attempt): boolean {
  return attempt.status !== "confirmed" && attempt.status !== "rejected";
}

function sameOperation(attempt: Attempt | OperationProof, scope: Operation, deployment: Deployment): boolean {
  return attempt.deploymentKey === scope.deploymentKey && attempt.owner === scope.owner &&
    attempt.method === scope.method && attempt.resourceId === scope.resourceId &&
    attempt.chainId === deployment.chainId && attempt.realmPath === deployment.realmPath &&
    attempt.revision === deployment.revision;
}

function storageKey(operation: Operation): string {
  return `hocku.tx.v1:${JSON.stringify([operation.deploymentKey, operation.owner, operation.method, operation.resourceId])}`;
}

function versionedReserveOperation(method: string) {
  return method === "SweepEarnings" || method === "ExitStrategy";
}

function recentKey(operation: Operation): string {
  return `hocku.tx.recent.v1:${JSON.stringify([operation.deploymentKey, operation.owner, operation.method])}`;
}

function lockKey(operation: Operation): string {
  return versionedReserveOperation(operation.method) ? recentKey(operation) : storageKey(operation);
}

export class Transactions {
  private readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  private readonly rpc: Pick<OnyxRpc, "verifyDeployment" | "execution">;
  private readonly exclusive: Exclusive;
  private readonly resolve: typeof resolveDeployment;

  constructor(
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
    rpc: Pick<OnyxRpc, "verifyDeployment" | "execution">,
    exclusive: Exclusive,
    resolve = resolveDeployment,
  ) {
    this.storage = storage;
    this.rpc = rpc;
    this.exclusive = exclusive;
    this.resolve = resolve;
  }

  restore(operation: Operation): Attempt | undefined {
    const deployment = this.resolve(operation.deploymentKey);
    if (!deployment) return;
    const raw = this.storage.getItem(storageKey(operation));
    if (raw === null) return;
    // Do not sign over a record we cannot safely reconcile.
    const attempt = JSON.parse(raw) as Attempt;
    if (!attempt || !sameOperation(attempt, operation, deployment) ||
        !validHeight(attempt.submittedAfterHeight) || !Number.isSafeInteger(attempt.submittedAt) ||
        typeof attempt.memo !== "string" ||
        !/^hocku:[0-9a-f-]{36}$/.test(attempt.memo) ||
        !["signing", "pending", "unknown", "confirmed", "rejected"].includes(attempt.status) ||
        (attempt.hash !== undefined && normalizeHash(attempt.hash) !== attempt.hash) ||
        (attempt.height !== undefined && !validHeight(attempt.height))) {
      throw new Error("The previous transaction cannot be safely restored.");
    }
    // Receipt amounts are derived from execution, never restored from storage.
    delete attempt.receiptAmount;
    // Signing may already have reached broadcast if the page disappeared.
    if (attempt.status === "signing") return { ...attempt, status: "unknown" };
    // Browser storage is attempt metadata, never a confirmed chain receipt.
    if (attempt.status === "confirmed") return { ...attempt, status: "pending" };
    return attempt;
  }

  restorePrevious(operation: Operation): Attempt | undefined {
    if (versionedReserveOperation(operation.method)) {
      const resourceId = this.storage.getItem(recentKey(operation));
      if (resourceId !== null) {
        if (!isResourceId(resourceId)) throw new Error("The previous position operation cannot be restored.");
        return this.restore({ ...operation, resourceId });
      }
    }
    return this.restore(operation);
  }

  submit(
    operation: Operation, call: Omit<Call, "memo" | "method">,
    wallet: Adena, identity: WalletIdentity, isCurrent: () => boolean,
    onStatus?: (attempt: Attempt) => void,
  ): Promise<Attempt> {
    const { deploymentKey, owner, method, resourceId } = operation;
    operation = { deploymentKey, owner, method, resourceId };
    const deployment = this.resolve(operation.deploymentKey);
    if (!deployment || !isAddress(operation.owner) || operation.owner !== identity.address ||
        !isResourceId(operation.resourceId) || !/^[A-Z][A-Za-z0-9]*$/.test(operation.method)) {
      return Promise.reject(new Error("This operation does not belong to a trusted deployment and wallet."));
    }
    const args = [...call.args];
    const attachedUgnot = call.attachedUgnot;
    return this.exclusive(lockKey(operation), async () => {
      const prior = this.restorePrevious(operation);
      if (prior && isOutstanding(prior)) throw new Error("Check the previous transaction before retrying.");
      const submittedAfterHeight = await this.rpc.verifyDeployment(deployment);
      const memo = `hocku:${crypto.randomUUID()}`;
      const sign = await prepareCall(wallet, identity, deployment, {
        method: operation.method, args: [...args, memo], attachedUgnot, memo,
      }, isCurrent);
      const attempt: Attempt = {
        ...operation, chainId: deployment.chainId, realmPath: deployment.realmPath,
        revision: deployment.revision, submittedAfterHeight, submittedAt: Date.now(), memo, status: "signing",
      };
      this.save(attempt);
      if (versionedReserveOperation(operation.method)) this.storage.setItem(recentKey(operation), operation.resourceId);
      onStatus?.({ ...attempt });
      let result: Attempt;
      try {
        const response = await sign();
        const hash = normalizeHash(response.data?.hash);
        const height = validHeight(response.data?.height) ? response.data.height : undefined;
        if (!hash && response.code === 4000 &&
            (response.type === "TRANSACTION_REJECTED" || response.type === "SIGN_REJECTED")) {
          result = { ...attempt, status: "rejected" };
        } else {
          result = { ...attempt, hash, height, status: hash ? "pending" : "unknown" };
        }
      } catch {
        result = { ...attempt, status: "unknown" };
      }
      this.save(result);
      onStatus?.({ ...result });
      return result;
    });
  }

  reconcile(operation: Operation, findOperation: FindOperation): Promise<Attempt | undefined> {
    return this.exclusive(lockKey(operation), async () => {
      const attempt = this.restore(operation);
      const deployment = this.resolve(operation.deploymentKey);
      if (!attempt || !deployment || !isOutstanding(attempt)) return attempt;
      let next: Attempt = { ...attempt, status: "unknown" };
      try {
        await this.rpc.verifyDeployment(deployment);
        const proof = await findOperation(attempt, deployment);
        if (proof && sameOperation(proof, operation, deployment) && proof.memo === attempt.memo &&
            (!attempt.hash || normalizeHash(proof.hash) === attempt.hash) &&
            validHeight(proof.height) && BigInt(proof.height) >= BigInt(attempt.submittedAfterHeight)) {
          const hash = normalizeHash(proof.hash);
          if (hash) {
            const execution = await this.rpc.execution(hash, proof.height);
            if (execution?.height === proof.height) {
              next = { ...attempt, hash, height: proof.height, status: execution.success ? "confirmed" : "rejected",
                receiptAmount: execution.success ? proof.receiptAmount : undefined };
            }
          }
        } else if (attempt.hash) {
          // Probe the known hash even if the operation reader has no match.
          // Execution alone cannot attribute this result to the current action.
          const execution = await this.rpc.execution(attempt.hash, attempt.height);
          if (!execution && attempt.status === "pending" && Date.now() - attempt.submittedAt < 30_000) {
            next = attempt;
          }
        }
      } catch {
        // A network error is not a rejection and does not make retry safe.
      }
      this.save(next);
      return next;
    });
  }

  async startNewInvoice(confirmed: Attempt): Promise<void> {
    if (confirmed.method !== "CreateInvoice") throw new Error("This is not an invoice creation.");
    await this.startNext(confirmed);
  }

  async startNext(confirmed: Attempt): Promise<void> {
    if (confirmed.status !== "confirmed" || !confirmed.hash) {
      throw new Error("Confirm the previous transaction before starting a new one.");
    }
    await this.exclusive(lockKey(confirmed), async () => {
      const stored = this.restore(confirmed);
      if (!stored || stored.memo !== confirmed.memo || stored.hash !== confirmed.hash) {
        throw new Error("The attempt changed. Check the previous transaction.");
      }
      this.storage.removeItem(storageKey(confirmed));
      if (versionedReserveOperation(confirmed.method) &&
          this.storage.getItem(recentKey(confirmed)) === confirmed.resourceId) {
        this.storage.removeItem(recentKey(confirmed));
      }
    });
  }

  private save(attempt: Attempt): void {
    const { deploymentKey, owner, method, resourceId, chainId, realmPath, revision,
      memo, submittedAt, submittedAfterHeight, status, hash, height } = attempt;
    const metadata = { deploymentKey, owner, method, resourceId, chainId, realmPath,
      revision, memo, submittedAt, submittedAfterHeight, status, hash, height };
    this.storage.setItem(storageKey(attempt), JSON.stringify(metadata));
  }
}

export function browserTransactions(rpc: OnyxRpc): Transactions {
  return new Transactions(window.localStorage, rpc, async (key, work) => {
    if (!navigator.locks) throw new Error("This browser cannot safely coordinate transaction attempts.");
    return await navigator.locks.request(key, work);
  });
}
