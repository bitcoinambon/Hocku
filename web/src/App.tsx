import { lazy, Suspense, useId, useLayoutEffect, useRef } from "react";
import { Link, NavLink, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Badge } from "./components/ui";
import { WalletStatus } from "./components/WalletStatus";
import { useWallet } from "./wallet/context";
import { Dashboard, NotFound } from "./routes/screens";
import { Landing } from "./routes/Landing";
import { Reserve } from "./features/reserve/ReservePage";
import { Goal } from "./features/goals/GoalPage";
import { NewInvoice } from "./features/invoices/OwnerInvoices";
import { Payment, Receipt } from "./features/invoices/PublicInvoice";

const Gallery = import.meta.env.DEV ? lazy(() => import("./dev/Gallery")) : null;

const workspaceLinks = [
  { title: "Menu", links: [
    { path: "/app", title: "Dashboard", icon: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z" },
    { path: "/reserve", title: "Reserve", icon: "M4 8h16v12H4z M3 4h18v4H3z M10 12h4" },
    { path: "/goal", title: "Goal", icon: "M12 21 3.8 12.8a5 5 0 0 1 7.1-7.1L12 6.8l1.1-1.1a5 5 0 0 1 7.1 7.1Z" },
  ] },
  { title: "Action", links: [
    { path: "/invoices/new", title: "New invoice", icon: "M5 3h14v18l-3-2-4 2-4-2-3 2z M9 8h6 M9 12h6" },
  ] },
];

function WorkspaceLinks({ onNavigate }: { onNavigate?: () => void }) {
  return <nav aria-label="Workspace">
    {workspaceLinks.map((group) => <div className="workspace-nav-group" key={group.title}>
      <p>{group.title}</p>
      {group.links.map((link) => <NavLink key={link.path} to={link.path} end onClick={onNavigate}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d={link.icon} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {link.title}
      </NavLink>)}
    </div>)}
  </nav>;
}

function WorkspaceMenu() {
  const menu = useRef<HTMLDialogElement>(null);
  const title = useId();
  return <>
    <button className="workspace-menu-button" type="button" aria-label="Open menu" aria-haspopup="dialog"
      onClick={() => menu.current?.showModal()}>☰</button>
    <dialog ref={menu} className="workspace-drawer" aria-labelledby={title} onClick={(event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}>
      <section>
        <div className="workspace-drawer-header">
          <h2 id={title}>Hocku</h2>
          <button className="workspace-icon-button" type="button" aria-label="Close menu"
            onClick={() => menu.current?.close()}>×</button>
        </div>
        <WorkspaceLinks onNavigate={() => menu.current?.close()} />
      </section>
    </dialog>
  </>;
}

function Shell({ owner = false }: { owner?: boolean }) {
  const { pathname } = useLocation();
  const { state } = useWallet();
  const content = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  useLayoutEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    content.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <header className={`site-header${owner ? " workspace-header" : ""}`}>
        <div className="site-bar container">
          {owner && <WorkspaceMenu />}
          <Link to="/" className="wordmark"><img src={`${import.meta.env.BASE_URL}hocku-logo.webp`} alt="" width="32" height="32" />Hocku</Link>
          <Badge>Onyx testnet</Badge>
          {owner && (state.status === "connected" || !["/app", "/reserve", "/goal", "/invoices/new"].includes(pathname)) && <WalletStatus />}
        </div>
      </header>
      <div className={owner ? "workspace-layout" : undefined}>
        {owner && <div className="workspace-decor" aria-hidden="true">
          <img src={`${import.meta.env.BASE_URL}gnot-logo.webp`} width="76" height="76" alt="" />
          <img src={`${import.meta.env.BASE_URL}hocku-spark.svg`} width="36" height="36" alt="" />
          <img src={`${import.meta.env.BASE_URL}hocku-credit-logo.webp`} width="68" height="68" alt="" />
          <svg viewBox="0 0 64 64" width="58" height="58"><use href={`${import.meta.env.BASE_URL}hocku-decor.svg#heart`} /></svg>
          <svg viewBox="0 0 64 64" width="64" height="64"><use href={`${import.meta.env.BASE_URL}hocku-decor.svg#land`} /></svg>
          <img src={`${import.meta.env.BASE_URL}hocku-spark.svg`} width="40" height="40" alt="" />
        </div>}
        {owner && <aside className="workspace-sidebar"><WorkspaceLinks /></aside>}
        <main className="container content" id="main-content" ref={content} tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </>
  );
}

export function App() {
  return (
    <Routes>
      <Route index element={<Landing />} />
      <Route element={<Shell owner />}>
        <Route path="app" element={<Dashboard />} />
        <Route path="invoices/new" element={<NewInvoice />} />
        <Route path="reserve" element={<Reserve />} />
        <Route path="goal" element={<Goal />} />
        {Gallery && <Route path="components" element={
          <Suspense fallback={<p role="status">Loading components…</p>}><Gallery /></Suspense>
        } />}
      </Route>
      <Route element={<Shell />}>
        <Route path="pay/:deployment/:invoiceId" element={<Payment />} />
        <Route path="receipt/:deployment/:invoiceId" element={<Receipt />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
