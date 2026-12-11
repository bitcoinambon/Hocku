import { useId } from "react";
import { WalletStatus } from "./WalletStatus";

export function WalletWelcome({ children }: { children: string }) {
  const titleId = useId();
  return <section className="workspace-welcome" aria-labelledby={titleId}>
    <img src={`${import.meta.env.BASE_URL}gnot-logo.webp`} alt="" width="56" height="56" />
    <h2 id={titleId}>Connect your wallet</h2>
    <p>{children}</p>
    <WalletStatus />
  </section>;
}
