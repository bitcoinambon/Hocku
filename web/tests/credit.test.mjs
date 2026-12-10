import assert from "node:assert/strict";
import { test } from "node:test";
import { ONYX_CHAIN, ONYX_RPC } from "../src/chain/manifest.ts";
import { OnyxRpc } from "../src/chain/rpc.ts";

const alice = `g1${"a".repeat(38)}`;
const bob = `g1${"c".repeat(38)}`;
const deployment = Object.freeze({
  key: "credit-fixture", chainId: ONYX_CHAIN, rpcUrl: ONYX_RPC,
  realmPath: "gno.land/r/demo/hocku_credit", realmAddress: bob, asset: "ugnot",
  strategyId: "hocku-credit-v1", strategyMode: "hocku-credit", creditOperator: bob,
  revision: "credit-revision", explorerTxTemplate: "https://explorer.example/tx/{hash}",
});
const identity = { ...deployment, address: bob };
const credit = {
  financed: true, advance: "18000000", advanceBps: 9000, financedHeight: "30", defaultedHeight: "0",
};
const financedInvoice = {
  id: "credit-001", payee: bob, asset: "ugnot", amount: "25000000", reserveBps: 2000,
  createdHeight: "20", expiryHeight: "100", status: "paid", credit,
  payment: {
    height: "31", spendable: "0", reserve: "5000000", financed: true,
    advance: "18000000", poolProceeds: "20000000",
  },
};
const pool = {
  operator: bob, asset: "ugnot", totalShares: "20000000", seniorAssets: "22000000",
  cash: "22000000", junior: "0", receivables: "0", realizedYield: "2000000",
  realizedLoss: "0", financedTotal: "18000000", defaultedTotal: "0", coverageBps: "10000",
  availableLiquidity: "22000000",
};

function response(value) {
  return Response.json({ result: { response: { ResponseBase: { Error: null,
    Data: Buffer.from(`(${JSON.stringify(JSON.stringify(value))} string)\n`).toString("base64"),
  } } } });
}

function mockRpc(values) {
  return new OnyxRpc(async (url) => {
    if (url.pathname === "/status") return Response.json({ result: {
      node_info: { network: ONYX_CHAIN },
      sync_info: { latest_block_height: "20", catching_up: false },
    } });
    const query = Buffer.from(url.searchParams.get("data").slice(2), "hex").toString();
    for (const [suffix, value] of Object.entries(values)) {
      if (query.includes(suffix)) return response(value);
    }
    throw new Error(`Unexpected query: ${query}`);
  });
}

test("financed and defaulted invoices parse with explicit credit fields", async () => {
  const rpc = mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": financedInvoice });
  const parsed = await rpc.readInvoice(deployment, financedInvoice.id);
  assert.equal(parsed?.credit?.financed, true);
  assert.equal(parsed?.payment?.financed, true);
  assert.equal(parsed?.payment?.poolProceeds, "20000000");
  assert.equal(parsed?.payment?.spendable, "0");

  const defaulted = {
    id: "credit-002", payee: bob, asset: "ugnot", amount: "10000000", reserveBps: 0,
    createdHeight: "20", expiryHeight: "40", status: "defaulted", payment: null,
    credit: { ...credit, advance: "9000000", financedHeight: "30", defaultedHeight: "41" },
  };
  assert.equal((await mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": defaulted })
    .readInvoice(deployment, defaulted.id))?.status, "defaulted");
});

test("pre-credit invoices remain readable and financed receipts must reconcile", async () => {
  const old = { id: "old-001", payee: bob, asset: "ugnot", amount: "100000000", reserveBps: 2000, status: "open" };
  assert.deepEqual(await mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": old })
    .readInvoice(deployment, old.id), old);

  const bad = { ...financedInvoice, payment: { ...financedInvoice.payment, poolProceeds: "19000000" } };
  await assert.rejects(mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": bad })
    .readInvoice(deployment, bad.id), /financed payment/);
  const cash = { ...financedInvoice, payment: { ...financedInvoice.payment, spendable: "1" } };
  await assert.rejects(mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": cash })
    .readInvoice(deployment, cash.id), /financed payment/);
  const noAdvance = { ...financedInvoice, credit: { ...credit, advance: "0" } };
  await assert.rejects(mockRpc({ "DeploymentIdentityJSON()": identity, "GetInvoiceJSON(": noAdvance })
    .readInvoice(deployment, noAdvance.id), /invoice credit/);
});

test("credit pool reads verify identity, accounting and coverage", async () => {
  const rpc = mockRpc({ "DeploymentIdentityJSON()": identity, "GetCreditPoolJSON()": pool });
  const parsed = await rpc.readCreditPool(deployment);
  assert.equal(parsed.seniorAssets, "22000000");
  assert.equal(parsed.coverageBps, 10000);
  assert.equal(parsed.availableLiquidity, "22000000");

  const mismatch = { ...pool, availableLiquidity: "21000000" };
  await assert.rejects(mockRpc({ "DeploymentIdentityJSON()": identity, "GetCreditPoolJSON()": mismatch })
    .readCreditPool(deployment), /accounting/);
  const coverage = { ...pool, junior: "1000000", receivables: "20000000", cash: "21000000",
    seniorAssets: "40000000", availableLiquidity: "20000000", coverageBps: "499" };
  await assert.rejects(mockRpc({ "DeploymentIdentityJSON()": identity, "GetCreditPoolJSON()": coverage })
    .readCreditPool(deployment), /coverage/);
});
