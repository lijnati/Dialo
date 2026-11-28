/* eslint-disable @next/next/no-img-element -- static brand SVGs; next/image adds nothing for vectors */
import { CallCard, LiveDashboard, NavShell, Reveal } from "@/components/landing/client";
import { links, threatModelUrl } from "@/components/landing/links";

const STEPS = [
  {
    n: "01",
    title: "Say what you want",
    body: "Ask for your balance, send test USDC to a saved contact, or add a contact.",
  },
  {
    n: "02",
    title: "Confirm with your keypad PIN",
    body: "The server reads back the stored amount and name first, so the voice agent cannot change them.",
  },
  {
    n: "03",
    title: "The Solana program checks the rules, then settles",
    body: "Daily limit, waiting period for new recipients, and freeze are checked on chain on every transfer.",
  },
];

const FLOW = ["Phone", "Voice agent", "Server", "Solana program"];

export default function Page() {
  const threatModel = threatModelUrl(links.repo);
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <NavShell>
        <nav className="container-x flex h-16 items-center justify-between gap-4" aria-label="Main">
          <a href="#top" className="nav-logo shrink-0" aria-label="Dialo, back to top">
            <img src="/brand/dialo-lockup-dark.svg" alt="Dialo" width={140} height={40} className="h-8 w-auto" />
          </a>
          <div className="hidden items-center md:flex">
            <a className="nav-link" href="#how">
              How it works
            </a>
            <a className="nav-link" href="#live">
              Live
            </a>
            <a className="nav-link" href="#safety">
              Safety
            </a>
            {links.repo && (
              <a className="nav-link" href={links.repo} target="_blank" rel="noreferrer">
                GitHub
              </a>
            )}
          </div>
          <span className="badge shrink-0">Devnet · test USDC</span>
        </nav>
      </NavShell>

      <main id="main" tabIndex={-1}>
        {/* Hero */}
        <section id="top" className="container-x grid items-center gap-12 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr] lg:pb-28">
          <div>
            <p className="eyebrow">Voice wallet on Solana devnet</p>
            <h1 className="mt-5 text-5xl font-semibold leading-[1.02] tracking-[-0.035em] sm:text-6xl lg:text-7xl">
              A wallet you can call.
            </h1>
            <p className="muted mt-6 max-w-xl text-lg leading-relaxed sm:text-xl">
              Dialo moves test USDC on Solana by phone. A Solana program, not our server, enforces your limits.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              {links.video && (
                <a className="btn btn-primary" href={links.video} target="_blank" rel="noreferrer">
                  Watch the 2-minute demo
                </a>
              )}
              <a className={links.video ? "btn" : "btn btn-primary"} href="#live">
                See it live
              </a>
            </div>
          </div>
          <div className="flex justify-center lg:justify-end">
            <CallCard />
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-t hairline py-20 sm:py-28" aria-labelledby="how-h">
          <Reveal className="container-x">
            <p className="eyebrow">How it works</p>
            <h2 id="how-h" className="mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">
              Three steps. The money rules live on chain.
            </h2>
            <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border hairline bg-[var(--line)] md:grid-cols-3">
              {STEPS.map((s) => (
                <li key={s.n} className="bg-[var(--bg)] p-7">
                  <span className="mono num text-sm text-[var(--accent)]">{s.n}</span>
                  <h3 className="mt-4 text-lg font-semibold tracking-tight">{s.title}</h3>
                  <p className="muted mt-3 leading-relaxed">{s.body}</p>
                </li>
              ))}
            </ol>
            <div className="mt-10">
              <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" aria-label="Request flow">
                {FLOW.map((f, i) => (
                  <li key={f} className="flex items-center gap-3">
                    <span className={`badge ${i === FLOW.length - 1 ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}>
                      {f}
                    </span>
                    {i < FLOW.length - 1 && (
                      <span aria-hidden className="muted">
                        →
                      </span>
                    )}
                  </li>
                ))}
              </ol>
              <p className="muted mt-4 max-w-3xl text-sm leading-relaxed">
                The phone, the voice agent and the server can request a transfer. Only the Solana program moves money,
                and it enforces the daily limit, the wait for new recipients and the freeze.
              </p>
            </div>
          </Reveal>
        </section>

        {/* Live */}
        <section id="live" className="border-t hairline py-20 sm:py-28" aria-labelledby="live-h">
          <Reveal className="container-x">
            <p className="eyebrow">Live</p>
            <h2 id="live-h" className="mt-4 text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">
              Live on Solana devnet
            </h2>
            <p className="muted mt-3 max-w-2xl">
              Real data from the demo vault. Nothing on this page can move money.
            </p>
            <div className="mt-10 rounded-[20px] border hairline p-4 sm:p-8">
              <LiveDashboard />
            </div>
          </Reveal>
        </section>

        {/* Safety */}
        <section id="safety" className="border-t hairline py-20 sm:py-28" aria-labelledby="safety-h">
          <Reveal className="container-x">
            <p className="eyebrow">Safety</p>
            <h2 id="safety-h" className="mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.025em] sm:text-4xl">
              Limits our own server cannot break.
            </h2>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              <SafetyCard
                title="Daily limit, enforced on chain"
                body="Asking for more than the daily limit fails inside the Solana program. The failed transaction is public."
                href={links.proofCap}
                label="Failed transaction: CapExceeded"
              />
              <SafetyCard
                title="New recipients wait first"
                body="A contact added by the service cannot be paid until its waiting period ends. The program rejects the payment."
                href={links.proofPending}
                label="Failed transaction: RecipientNotActive"
              />
              <SafetyCard
                title="Freeze in one sentence"
                body="Ask Dialo to freeze your wallet, no PIN needed. Three wrong PINs freeze it too. Then no money leaves until the owner or admin unfreezes."
                href={links.proofFreeze}
                label="Freeze transaction (after 3 wrong PINs)"
              />
            </div>
          </Reveal>
        </section>

        {/* What is real */}
        <section className="border-t hairline py-20 sm:py-24" aria-labelledby="real-h">
          <Reveal className="container-x">
            <h2 id="real-h" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              What is real
            </h2>
            <div className="mt-8 grid gap-px overflow-hidden rounded-2xl border hairline bg-[var(--line)] md:grid-cols-2">
              <div className="bg-[var(--bg)] p-7">
                <h3 className="eyebrow text-[var(--accent)]">Real</h3>
                <ul className="mt-4 space-y-3 leading-relaxed">
                  <li>A Solana program on devnet.</li>
                  <li>Signed transactions you can open on the explorer, including failed ones.</li>
                  <li>A real phone call through ElevenLabs and Twilio.</li>
                  <li>A dashboard that reads the chain.</li>
                </ul>
              </div>
              <div className="bg-[var(--bg)] p-7">
                <h3 className="eyebrow">Not real</h3>
                <ul className="muted mt-4 space-y-3 leading-relaxed">
                  <li>The token is test USDC, a self-made devnet mint, not real USDC.</li>
                  <li>The phone number is a Twilio trial.</li>
                  <li>The dashboard shows one demo vault.</li>
                  <li>New recipients wait 120 seconds for the demo. The production default is 24 hours.</li>
                </ul>
              </div>
            </div>
            {threatModel && (
              <a className="link mt-6 inline-flex min-h-[44px] items-center" href={threatModel} target="_blank" rel="noreferrer">
                Read the threat model
              </a>
            )}
          </Reveal>
        </section>
      </main>

      <footer className="border-t hairline py-14">
        <div className="container-x grid gap-10 md:grid-cols-[1fr_auto]">
          <div>
            <img src="/brand/dialo-lockup-dark.svg" alt="Dialo" width={140} height={40} className="h-8 w-auto" />
            <p className="muted mt-5 text-sm">Built for the Dev3pack Global Hackathon.</p>
            <p className="muted mt-1 text-sm">Built with Solana, ElevenLabs, Supabase, Twilio, Helius, Vercel.</p>
          </div>
          <ul className="flex flex-wrap gap-x-2 text-sm md:flex-col md:items-end">
            {links.repo && (
              <li>
                <a className="nav-link" href={links.repo} target="_blank" rel="noreferrer">
                  GitHub
                </a>
              </li>
            )}
            {links.program && (
              <li>
                <a className="nav-link" href={links.program} target="_blank" rel="noreferrer">
                  Program on the explorer
                </a>
              </li>
            )}
            <li>
              <a className="nav-link" href="#live">
                Live dashboard
              </a>
            </li>
          </ul>
        </div>
        <p className="container-x muted mt-10 text-sm">
          © 2026 Dialo. Not audited. Devnet only.
        </p>
      </footer>
    </>
  );
}

function SafetyCard(p: { title: string; body: string; href: string | null; label: string }) {
  return (
    <article className="card flex flex-col p-7">
      <h3 className="text-lg font-semibold tracking-tight">{p.title}</h3>
      <p className="muted mt-3 flex-1 leading-relaxed">{p.body}</p>
      {p.href && (
        <a className="link mt-6 inline-flex min-h-[44px] items-center text-sm" href={p.href} target="_blank" rel="noreferrer">
          {p.label}
        </a>
      )}
    </article>
  );
}
