export const ONYX_CHAIN = "onyx-1";
export const ONYX_RPC = "https://rpc.onyx.testnets.gno.land";

const allowedCalls = {
  receiver: { Observe: "", Fund: "1000ugnot", Touch: "", Refund: "" },
  forwarder: { Observe: "", Touch: "" },
};

export async function readAccount(wallet) {
  if (!wallet) throw new Error("Adena extension is unavailable.");
  const account = await wallet.GetAccount();
  const data = account?.data;
  if (account?.code !== 0 || !/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(data?.address ?? "")) {
    throw new Error(account?.message || "Connect an Adena account first.");
  }
  return { address: data.address, chainId: data.chainId };
}

export async function runProbe(wallet, connected, namespace, target, operation) {
  const suffix = target === "receiver" ? "hocku_probe" : "hocku_probe_forward";
  if (!/^g1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(namespace)) {
    throw new Error("Enter the deployer's test address.");
  }
  if (!Object.hasOwn(allowedCalls, target) || !Object.hasOwn(allowedCalls[target], operation)) {
    throw new Error("Unknown probe operation.");
  }

  const [account, network] = await Promise.all([readAccount(wallet), wallet.GetNetwork()]);
  if (network?.code !== 0 || account.chainId !== ONYX_CHAIN || network.data?.chainId !== ONYX_CHAIN ||
      network.data?.rpcUrl?.replace(/\/$/, "") !== ONYX_RPC) {
    throw new Error("Select Onyx with the official RPC before signing.");
  }
  if (connected?.address !== account.address || connected.chainId !== account.chainId) {
    throw new Error("Account or chain changed; refresh the connection before signing.");
  }

  return wallet.DoContract({
    messages: [{
      type: "/vm.m_call",
      value: {
        caller: account.address,
        pkg_path: `gno.land/r/${namespace}/${suffix}`,
        func: operation,
        send: allowedCalls[target][operation],
        args: [],
      },
    }],
  });
}
