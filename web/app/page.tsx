/* eslint-disable @next/next/no-img-element -- static brand SVGs; next/image adds nothing for vectors */
import Link from "next/link";
import { GitHubIcon, SolanaIcon } from "@/components/BrandIcons";
import PixelScene from "@/components/PixelScene";
import { CallCard, LiveDashboard, Reveal } from "@/components/landing/client";
import { links, threatModelUrl } from "@/components/landing/links";
import { PixelArt } from "@/components/pixel/PixelArt";
import { shortAddress } from "@/lib/format";

const PROGRAM_ID = process.env.NEXT_PUBLIC_PROGRAM_ID ?? "";

const STEPS = [
  {
    tone: "mint",
    icon: "phone",
    title: "Say what you want.",
    body: "Ask for your balance, send test USDC to a saved contact, or add a contact. No app, just a call.",
  },
  {
    tone: "cream",
    icon: "hourglass",
    title: "Confirm with your keypad PIN.",
    body: "The server reads the stored amount and name back to you first, so the voice agent cannot change them.",
  },
  {
    tone: "ice",
    icon: "shield",
    title: "The program checks the rules, then settles.",
    body: "The daily limit, the wait for new recipients and the freeze are checked on chain on every transfer.",
  },
] as const;

// Each answer is drawn from docs/SECURITY.md and the milestone reports, weak spots included.
const FAQ = [
  {
    q: "What is Dialo?",
    a: "A stablecoin wallet you use with a normal phone call. You say what you want, like your balance or sending money to a saved contact, and confirm with a PIN on your keypad. No app, no internet and no seed phrase. A Solana program, not our server, enforces the daily limit, the wait before a new contact can be paid, and the freeze.",
  },
  {
    q: "Is this real money?",
    a: "No. Dialo runs on Solana devnet with test USDC, a token we minted ourselves for the demo. It is not real USDC and has no value.",
  },
  {
    q: "Can I call it from any phone?",
    a: "That is the design: a voice call and keypad digits, so a feature phone works and there is nothing to install. For the hackathon only enrolled numbers work, through a Twilio trial line.",
  },
  {
    q: "What if someone steals my phone or spoofs my number?",
    a: "They can hear the balance, freeze the wallet and add a contact that starts out waiting. They cannot send without your PIN, go past the daily limit, pay a contact that is still waiting, or unfreeze. Three wrong PINs freeze the wallet on chain.",
  },
  {
    q: "Can Dialo's server drain a wallet?",
    a: "Not past the limits. The server key can only tighten them: it cannot raise the cap, shorten the wait or unfreeze. A compromised server could still add its own wallet, wait out the delay in public view on this page, then send up to the daily limit. The worst case is twice the limit within 24 hours, across a window boundary.",
  },
  {
    q: "What does the voice agent see?",
    a: "Your words, and the PIN digits you type. The digits are redacted from transcripts but appear in the agent platform's tool-call records for 3 days. The agent never sees a wallet address and cannot set the amount at the moment you confirm.",
  },
  {
    q: "Is it audited?",
    a: "No. It is a hackathon build on devnet. One team key is both the config admin and the program's upgrade authority, and that key could replace the program. Production would need a multisig or an immutable program.",
  },
];

export default function Page() {
  const threatModel = threatModelUrl(links.repo);
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      <header className="sky-hero on-art" id="top">
        <PixelScene preset="highland" seed={7} sunX={0.08} sunY={0.36} sky={["#2a6aa8", "#4583bb", "#7ea6c6", "#e8c995", "#f2ad70"]} textSafe parallax />
        <div className="sky-shade" />
        <div className="critter bob" style={{ right: "8%", top: "50%" }} data-depth="0.8">
          <PixelArt name="butterfly" scale={4} />
        </div>

        <nav className="glass-nav" aria-label="Main">
          <a href="#top" className="nav-logo shrink-0" aria-label="Dialo, back to top">
            <img src="/brand/dialo-lockup-light.svg" alt="Dialo" width={112} height={32} className="h-8 w-auto" />
          </a>
          <div className="links">
            <a href="#how">How it works</a>
            <a href="#live">Live</a>
            <a href="#safety">Safety</a>
            <a href="#faq">FAQ</a>
            {links.repo && (
              <a href={links.repo} target="_blank" rel="noreferrer" className="gap-2">
                <GitHubIcon /> GitHub
              </a>
            )}
          </div>
          <span className="devnet-pill">Devnet · test USDC</span>
        </nav>

        <div className="hero-copy">
          <p className="hero-tag">
            <SolanaIcon size={14} /> Built on Solana · devnet demo
          </p>
          <h1 className="hero-title">
            A stablecoin wallet you can <em>call.</em>
            <br />
            Its limits live on Solana.
          </h1>
          <p className="hero-lede">
            Dial a number, say what you want, confirm with your keypad PIN. A Solana program, not our server, keeps the
            rules. The demo moves test USDC on devnet.
          </p>
          <div className="sky-actions">
            {links.video && (
              <a className="btn btn-butter" href={links.video} target="_blank" rel="noreferrer">
                Watch the 2-minute demo <span className="i i-ne">↗</span>
              </a>
            )}
            <a className={`btn ${links.video ? "btn-sheet" : "btn-butter"}`} href="#live">
              See it live <span className="i">→</span>
            </a>
          </div>
        </div>

        <div className="hero-card">
          <div className="phone-sprite" data-depth="0.6">
            <PixelArt name="phone" scale={5} className="ringing" />
          </div>
          <CallCard />
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        {/* Proof strip: facts only, with their sources */}
        <div className="proof">
          <div className="container">
            <span className="inline-flex items-center gap-2">
              <SolanaIcon size={15} /> Solana devnet program{" "}
              {links.program && PROGRAM_ID ? (
                <a className="link mono" href={links.program} target="_blank" rel="noreferrer">
                  {shortAddress(PROGRAM_ID)}
                </a>
              ) : null}
            </span>
            <div className="proof-items">
              <span>
                <PixelArt name="shield" scale={2} />
                Daily limit, recipient wait and freeze enforced on chain
              </span>
              <i className="proof-sep" />
              {/* Counts from docs/M6-REPORT.md (anchor test --skip-build, server pnpm test) */}
              <span>
                <strong>46</strong> program tests
              </span>
              <span>
                <strong>94</strong> server tests
              </span>
            </div>
          </div>
        </div>

        <section className="block" id="how" aria-labelledby="how-h">
          <div className="container">
            <Reveal className="head">
              <h2 id="how-h" className="h2">
                Say it once.
                <br />
                The chain checks it.
              </h2>
              <p>Three steps from a phone call to a settled transfer. Your words start it. The Solana program decides.</p>
            </Reveal>
            <ol className="cards">
              {STEPS.map((s, i) => (
                <li key={s.title} className={`step-card ${s.tone}`}>
                  <span className="step-n">{i + 1}</span>
                  <div className="step-art">
                    <PixelArt name={s.icon} scale={s.icon === "phone" ? 6 : 10} className="text-[var(--ink)] opacity-80" />
                  </div>
                  <h3 className="h3">{s.title}</h3>
                  <p>{s.body}</p>
                </li>
              ))}
            </ol>
            <p className="trust-line">
              The phone, the voice agent and the server can ask for a transfer. Only the Solana program moves money, and it
              enforces the daily limit, the wait for new recipients and the freeze.
            </p>
          </div>
        </section>

        <section className="block" id="live" aria-labelledby="live-h" style={{ paddingTop: 20 }}>
          <div className="container">
            <div className="head">
              <h2 id="live-h" className="h2">
                Live on Solana devnet
              </h2>
              <p>Real data from the demo vault. Nothing on this page can move money.</p>
            </div>
            <div className="live-frame">
              <LiveDashboard />
            </div>
          </div>
        </section>

        <section className="block" id="safety" aria-labelledby="safety-h" style={{ paddingTop: 30 }}>
          <div className="container">
            <div className="feature">
              <Reveal>
                <p className="eyebrow">Safety</p>
                <h2 id="safety-h" className="h2 mt-4">
                  Ask for too much.
                  <br />
                  The program says no.
                </h2>
                <p className="muted mt-5 max-w-[46ch] leading-[1.8]">
                  On a real call, the agent was asked to send more than the daily limit. The server passed it on. The Solana
                  program refused it with CapExceeded, and no money moved. The failed transaction is public.
                </p>
                {links.proofCap && (
                  <p className="mt-6">
                    <a className="link" href={links.proofCap} target="_blank" rel="noreferrer">
                      Open the failed transaction on Solana Explorer ↗
                    </a>
                  </p>
                )}
              </Reveal>
              <div className="art-panel">
                <div className="receipt">
                  <div className="receipt-top text-[var(--danger)]">
                    <PixelArt name="shield" scale={2} />
                    Blocked by the Dialo program: daily limit (CapExceeded)
                  </div>
                  <div className="px-[18px] py-6">
                    <p className="muted text-sm">What happened</p>
                    <p className="mt-2 text-lg font-semibold leading-snug">The send went past the daily limit. No money moved.</p>
                  </div>
                  <div className="receipt-row">
                    <span>Checked by</span>
                    <span className="font-semibold text-[var(--ink)]">the Solana program</span>
                  </div>
                  <div className="receipt-row">
                    <span>Can the server override it?</span>
                    <span className="font-semibold text-[var(--ink)]">No</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="proof-mini">
              <article className="mini mint">
                <h3 className="h3 flex items-center gap-2.5">
                  <PixelArt name="hourglass" scale={2} /> New recipients wait first.
                </h3>
                <p className="muted mt-2 leading-[1.8]">
                  A contact added by the service cannot be paid until its wait ends. The program rejects the payment.
                </p>
                {links.proofPending && (
                  <a className="link mt-2 inline-flex min-h-[44px] items-center" href={links.proofPending} target="_blank" rel="noreferrer">
                    Failed transaction: RecipientNotActive ↗
                  </a>
                )}
              </article>
              <article className="mini ice">
                <h3 className="h3 flex items-center gap-2.5">
                  <PixelArt name="snowflake" scale={2} /> Freeze in one sentence.
                </h3>
                <p className="muted mt-2 leading-[1.8]">
                  Ask Dialo to freeze your wallet, no PIN needed. Three wrong PINs freeze it too. Then no money leaves until the
                  owner or admin unfreezes.
                </p>
                {links.proofFreeze && (
                  <a className="link mt-2 inline-flex min-h-[44px] items-center" href={links.proofFreeze} target="_blank" rel="noreferrer">
                    Freeze transaction (after 3 wrong PINs) ↗
                  </a>
                )}
              </article>
            </div>
          </div>
        </section>

        <section className="block" aria-labelledby="real-h" style={{ paddingTop: 0 }}>
          <div className="container">
            <Reveal className="head">
              <h2 id="real-h" className="h2">
                What is real.
                <br />
                What is not, yet.
              </h2>
              <p>A hackathon demo should say plainly what it proves. Here is the line.</p>
            </Reveal>
            <div className="real-cols">
              <div className="step-card mint !min-h-0">
                <h3 className="h3">Real</h3>
                <ul>
                  <li><PixelArt name="check" scale={2} />A Solana program on devnet.</li>
                  <li><PixelArt name="check" scale={2} />Signed transactions you can open on the explorer, including failed ones.</li>
                  <li><PixelArt name="check" scale={2} />A real phone call through ElevenLabs and Twilio.</li>
                  <li><PixelArt name="check" scale={2} />A dashboard that reads the chain.</li>
                </ul>
              </div>
              <div className="step-card cream !min-h-0">
                <h3 className="h3">Not real</h3>
                <ul>
                  <li><PixelArt name="cross" scale={2} />The token is test USDC, a self-made devnet mint, not real USDC.</li>
                  <li><PixelArt name="cross" scale={2} />The phone line is a Twilio trial.</li>
                  <li><PixelArt name="cross" scale={2} />The dashboard shows one demo vault.</li>
                  <li><PixelArt name="cross" scale={2} />New recipients wait 120 seconds for the demo. The production default is 24 hours.</li>
                  <li><PixelArt name="cross" scale={2} />Not audited.</li>
                </ul>
              </div>
            </div>
            {threatModel && (
              <a className="link mt-6 inline-flex min-h-[44px] items-center" href={threatModel} target="_blank" rel="noreferrer">
                Read the threat model ↗
              </a>
            )}
          </div>
        </section>

        <section className="block" id="faq" aria-labelledby="faq-h" style={{ paddingTop: 20 }}>
          <div className="container faq">
            <div className="faq-l">
              <PixelArt name="phone" scale={4} />
              <h2 id="faq-h" className="h2 mt-5">
                Fair questions.
                <br />
                Plain answers.
              </h2>
              <p className="muted mt-3">Including the parts that are not finished.</p>
            </div>
            <div>
              {FAQ.map((f) => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <section className="final on-art" aria-labelledby="final-h">
        <PixelScene preset="meadow" seed={23} sky={["#1f5490", "#2f6aa8", "#5a8cc4", "#d9c3c2", "#f2d2a8"]} sunX={0.14} sunY={0.16} textSafe />
        <div className="sky-shade" />
        <div className="critter sway" style={{ right: "10%", top: "24%" }}>
          <PixelArt name="bee" scale={4} />
        </div>
        <h2 id="final-h">
          Call your wallet.
          <br />
          Keep your limits.
        </h2>
        <p>{links.video ? "Watch a real call, then read the code." : "Watch the vault live, then read the code."}</p>
        <div className="sky-actions">
          {links.video && (
            <a className="btn btn-butter" href={links.video} target="_blank" rel="noreferrer">
              Watch the 2-minute demo <span className="i i-ne">↗</span>
            </a>
          )}
          {links.repo && (
            <a className={`btn ${links.video ? "btn-sheet" : "btn-butter"}`} href={links.repo} target="_blank" rel="noreferrer">
              <GitHubIcon /> Read the code on GitHub <span className="i i-ne">↗</span>
            </a>
          )}
          {!links.video && !links.repo && (
            <a className="btn btn-butter" href="#live">
              See it live <span className="i">→</span>
            </a>
          )}
        </div>
      </section>

      <footer className="site">
        <div className="container">
          <div className="foot-top">
            <div>
              <img src="/brand/dialo-lockup-light.svg" alt="Dialo" width={126} height={36} className="h-9 w-auto" />
              <p className="muted mt-3">Built for the Dev3pack Global Hackathon.</p>
              <p className="muted mt-1">Built with Solana, ElevenLabs, Supabase, Twilio, Helius, Vercel.</p>
            </div>
            <nav aria-label="Footer">
              <a href="#how">How it works</a>
              <a href="#live">Live</a>
              <Link href="/live">Full-screen live view</Link>
              <a href="#faq">FAQ</a>
              {links.repo && (
                <a href={links.repo} target="_blank" rel="noreferrer" className="gap-2">
                  <GitHubIcon /> GitHub
                </a>
              )}
              {links.program && (
                <a href={links.program} target="_blank" rel="noreferrer">
                  Program on the explorer ↗
                </a>
              )}
            </nav>
          </div>
          <div className="foot-bot">
            <span>© 2026 Dialo</span>
            <span>Devnet only. Not audited.</span>
          </div>
        </div>
      </footer>
    </>
  );
}
