import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { connectWallet, onOnyx, readWallet, type WalletIdentity } from "./adena.ts";

type WalletState =
  | { status: "checking" | "connecting" | "missing" | "disconnected" }
  | { status: "connected" | "wrong-network"; identity: WalletIdentity }
  | { status: "error"; message: string };

const WalletContext = createContext<{
  state: WalletState;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
  isCurrent: (identity: WalletIdentity) => boolean;
} | undefined>(undefined);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WalletState>({ status: "checking" });
  const current = useRef<WalletIdentity | undefined>(undefined);
  const generation = useRef(0);
  const connecting = useRef(false);

  const read = useCallback(async (prompt: boolean) => {
    const revision = ++generation.current;
    current.current = undefined;
    const wallet = window.adena;
    if (!wallet) { setState({ status: "missing" }); return; }
    setState({ status: prompt ? "connecting" : "checking" });
    try {
      if (prompt) await connectWallet(wallet);
      const identity = await readWallet(wallet);
      if (generation.current !== revision) return;
      if (!identity) { setState({ status: "disconnected" }); return; }
      current.current = identity;
      setState({ status: onOnyx(identity) ? "connected" : "wrong-network", identity });
    } catch (error) {
      if (generation.current === revision) {
        setState({ status: "error", message: error instanceof Error ? error.message : "Adena is unavailable." });
      }
    }
  }, []);

  const connect = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    try { await read(true); } finally { connecting.current = false; }
  }, [read]);

  useEffect(() => {
    const wallet = window.adena;
    const refresh = () => { if (!connecting.current) void read(false); };
    const changed = () => { void read(false); };
    refresh();
    wallet?.On?.("changedAccount", changed);
    wallet?.On?.("changedNetwork", changed);
    window.addEventListener("focus", refresh);
    window.addEventListener("load", refresh);
    return () => {
      ++generation.current;
      current.current = undefined;
      wallet?.Off?.("changedAccount", changed);
      wallet?.Off?.("changedNetwork", changed);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("load", refresh);
    };
  }, [read]);

  return <WalletContext.Provider value={{
    state, connect,
    refresh: () => read(false),
    isCurrent: (identity) => identity === current.current,
  }}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const wallet = useContext(WalletContext);
  if (!wallet) throw new Error("WalletProvider is missing.");
  return wallet;
}
