import { Badge, Button } from "./ui";
import { useWallet } from "../wallet/context";

export function WalletStatus() {
  const { state, connect } = useWallet();
  const busy = state.status === "checking" || state.status === "connecting";
  const connected = state.status === "connected";
  const wrongNetwork = state.status === "wrong-network";
  const hint = state.status === "missing" ? "Adena is not installed."
    : state.status === "error" ? state.message
    : wrongNetwork ? "Switch to Onyx testnet in Adena (onyx-1, rpc.onyx.testnets.gno.land)." : "";

  return <div className="wallet-status">
    <span role="status" className="wallet-feedback">
      {hint && <Badge tone={wrongNetwork ? "warning" : "neutral"}>{hint}</Badge>}
      {connected && <Badge tone="positive">
        <span title={state.identity.address} aria-hidden="true">
          {state.identity.address.slice(0, 8)}…{state.identity.address.slice(-6)}
        </span>
        <span className="visually-hidden">Connected wallet {state.identity.address}</span>
      </Badge>}
      {busy && <span className="visually-hidden">Checking Adena wallet.</span>}
    </span>
    <Button variant="tertiary" aria-disabled={busy} onClick={() => { if (!busy) void connect(); }}>
      {busy ? "Checking wallet…" : connected || wrongNetwork ? "Refresh wallet" : "Connect Adena"}
    </Button>
  </div>;
}
