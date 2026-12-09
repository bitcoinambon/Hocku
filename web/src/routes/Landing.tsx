import { Link } from "react-router-dom";

export function Landing() {
  const assets = import.meta.env.BASE_URL;
  return <div className="landing">
    <a className="skip-link" href="#landing-main">Skip to main content</a>
    <header className="landing-header">
      <Link to="/" className="landing-brand"><img src={`${import.meta.env.BASE_URL}hocku-mark.svg`} alt="" width="28" height="28" />Hocku</Link>
      <nav aria-label="About Hocku">
        <a href="#how">How it works</a><a href="#protocols">Network</a><a href="#compare">Why Hocku</a>
      </nav>
      <span className="landing-network">Onyx testnet</span>
    </header>
    <main id="landing-main">
      <section className="landing-hero">
        <div className="landing-decor" aria-hidden="true">
          <img className="landing-decor-piece decor-1" src={`${assets}gnot-coin.svg`} alt="" />
          <img className="landing-decor-piece decor-5" src={`${assets}hocku-spark.svg`} alt="" />
          {(["heart", "tavern", "land", "swap"] as const).map((motif) =>
            <svg key={motif} className={`landing-decor-piece decor-${motif}`} viewBox="0 0 64 64">
              <use href={`${assets}hocku-decor.svg#${motif}`} />
            </svg>)}
        </div>
        <div className="landing-hero-inner">
          <div className="landing-intro">
            <h1>Save a slice of every payment, automatically</h1>
            <p>Hocku splits each GNOT invoice payment: part stays ready to spend, part goes straight into your reserve on Gno.land.</p>
            <div className="landing-actions">
              <Link className="landing-button landing-button-primary" to="/app">Open the app</Link>
              <a className="landing-button" href="#how">How it works</a>
            </div>
          </div>
          <aside className="landing-example" aria-label="Illustrative payment split">
            <p className="landing-caption">Someone just paid you · Example</p>
            <p className="landing-amount"><img src={`${assets}gnot-coin.svg`} width="28" height="28" alt="" />100 GNOT</p>
            <div className="landing-meter" aria-hidden="true" />
            <dl><div><dt>Ready to spend</dt><dd>80 GNOT</dd></div><div><dt>Set aside</dt><dd>20 GNOT</dd></div></dl>
          </aside>
        </div>
      </section>
      <section className="landing-section" id="how">
        <h2>How it works</h2>
        <ol className="landing-steps">
          <li><strong>Create an invoice</strong><p>Choose how much of each payment to set aside.</p></li>
          <li><strong>Share the link</strong><p>Your client reviews the exact amount and pays in GNOT.</p></li>
          <li><strong>Build your reserve</strong><p>The split happens as soon as the payment settles.</p></li>
        </ol>
      </section>
      <section className="landing-section" id="protocols">
        <h2>Built on Gno.land</h2>
        <div className="landing-protocols">
          <div><svg viewBox="0 0 64 64" aria-hidden="true"><use href={`${assets}hocku-decor.svg#land`} /></svg><strong>Gno.land</strong><p>GNOT payments on Onyx testnet.</p></div>
          <div><svg viewBox="0 0 64 64" aria-hidden="true"><use href={`${assets}hocku-decor.svg#tavern`} /></svg><strong>Gnome Tavern</strong><p>Built for the Gno.land hackathon.</p></div>
          <div><svg viewBox="0 0 64 64" aria-hidden="true"><use href={`${assets}hocku-decor.svg#swap`} /></svg><strong>GnoSwap</strong><p>Strategy candidate. Live yield is unavailable.</p></div>
        </div>
      </section>
      <section className="landing-section" id="compare">
        <h2>Saving by accident vs. saving on purpose</h2>
        <div className="landing-compare">
          <div><strong>Save what’s left</strong><p>Move money manually after each payment.</p></div>
          <div><strong>Save with Hocku</strong><p>Set the split upfront and track your reserve separately.</p></div>
        </div>
      </section>
      <section className="landing-final">
        <h2>Split your first payment</h2>
        <Link className="landing-button landing-button-primary" to="/app">Open the app</Link>
      </section>
    </main>
    <footer className="landing-footer">Hocku · Gno.land Onyx testnet</footer>
  </div>;
}
