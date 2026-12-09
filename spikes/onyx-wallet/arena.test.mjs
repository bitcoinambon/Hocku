import assert from "node:assert/strict";
import test from "node:test";
import { ONYX_CHAIN, ONYX_RPC, runProbe } from "./arena.mjs";

const namespace = `g1${"a".repeat(38)}`;
const connected = { address: namespace, chainId: ONYX_CHAIN };

function wallet(account = connected, network = { chainId: ONYX_CHAIN, rpcUrl: ONYX_RPC }) {
  const calls = [];
  return {
    calls,
    GetAccount: async () => ({ code: 0, data: account }),
    GetNetwork: async () => ({ code: 0, data: network }),
    DoContract: async (payload) => {
      calls.push(payload);
      return { status: "failure", message: "User rejected" };
    },
  };
}

test("funding sends exactly 1000ugnot and preserves the wallet rejection", async () => {
  const probe = wallet();
  const result = await runProbe(probe, connected, namespace, "receiver", "Fund");
  assert.equal(result.status, "failure");
  assert.deepEqual(probe.calls, [{ messages: [{
    type: "/vm.m_call",
    value: {
      caller: namespace,
      pkg_path: `gno.land/r/${namespace}/hocku_probe`,
      func: "Fund",
      send: "1000ugnot",
      args: [],
    },
  }] }]);
});

test("wrong chain, RPC, or changed account never reaches DoContract", async () => {
  for (const probe of [
    wallet({ ...connected, chainId: "gnoland-1" }),
    wallet(connected, { chainId: ONYX_CHAIN, rpcUrl: "https://example.invalid" }),
    wallet({ ...connected, address: `g1${"c".repeat(38)}` }),
  ]) {
    await assert.rejects(runProbe(probe, connected, namespace, "receiver", "Fund"));
    assert.equal(probe.calls.length, 0);
  }
});

test("only the probe namespace and approved functions can be called", async () => {
  const probe = wallet();
  await assert.rejects(runProbe(probe, connected, "../demo", "receiver", "Fund"));
  await assert.rejects(runProbe(probe, connected, namespace, "forwarder", "Fund"));
  assert.equal(probe.calls.length, 0);
});
