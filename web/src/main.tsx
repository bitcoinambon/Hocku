import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { WalletProvider } from "./wallet/context";

createRoot(document.getElementById("root")!).render(
  <StrictMode><BrowserRouter><WalletProvider><App /></WalletProvider></BrowserRouter></StrictMode>,
);
