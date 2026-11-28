"use client";
import { useMemo, useState } from "react";
import { config, configProblems } from "@/lib/config";
import {
  capMeter,
  explorerAddress,
  explorerTx,
  formatAmount,
  recipientState,
  relativeTime,
  shortAddress,
  vaultFeed,
  type FeedItem,
} from "@/lib/format";
import { useChain, useFeed, useNow, type ChainStatus, type FeedMode } from "./hooks";

export default function Dashboard() {
  const problems = configProblems();
  if (problems.length) {
    return (
      <Shell chain="loading" feed="paused">
        <p className="card p-6">Dashboard is not configured: {problems.join(", ")}.</p>
      </Shell>
    );
  }
  return <Live />;
}

function Live() {
  const now = useNow();
  const chain = useChain();
  const feed = useFeed(chain.refresh, chain.snap?.signatures ?? null);
  const snap = chain.snap;

  const items = useMemo(
    () => (snap ? vaultFeed(feed.rows, snap.signatures, config.vault).slice(0, 30) : []),
    [feed.rows, snap]
  );

  // Rows present at first full load are history; anything after gets the arrival highlight.
  const [historyIds, setHistoryIds] = useState<ReadonlySet<number> | null>(null);
  const ready = feed.loaded && snap !== null;
  if (ready && historyIds === null) setHistoryIds(new Set(feed.rows.map((r) => r.id))); // set-once during render

  return (
    <Shell chain={chain.status} feed={feed.mode}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <WalletCard status={chain.status} snap={snap} now={now} />
        <section aria-labelledby="feed-h" className="card flex flex-col p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="feed-h" className="text-lg font-semibold">
              Live activity
            </h2>
            <FeedBadge mode={feed.mode} />
          </div>
          {feed.mode === "paused" && (
            <p role="status" className="notice mt-3">
              Live updates paused, retrying. The wallet card still reads the chain directly.
            </p>
          )}
          <ol className="mt-4 flex flex-col gap-3" aria-live="polite">
            {items.map((it) => (
              <FeedEntry key={it.id} item={it} now={now} fresh={historyIds !== null && !historyIds.has(it.id)} />
            ))}
          </ol>
          {ready && items.length === 0 && <p className="muted mt-6 text-center text-lg">Waiting for the first call</p>}
          {!ready && <p className="muted mt-6 text-center">Loading activity…</p>}
        </section>
      </div>
    </Shell>
  );
}

function Shell({ chain, feed, children }: { chain: ChainStatus; feed: FeedMode; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">Dialo</h1>
          <span className="badge">Devnet · test USDC, not real money</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="muted">
            Program{" "}
            <a className="link mono" href={explorerAddress(config.programId)} target="_blank" rel="noreferrer">
              {shortAddress(config.programId)}
            </a>
          </span>
          {config.programId && <CopyButton value={config.programId} label="program id" />}
          <ChainBadge status={chain} />
        </div>
      </header>
      <main className="mt-6 flex-1" data-feed-mode={feed}>
        {children}
      </main>
      <footer className="mt-8 border-t pt-5 text-sm" style={{ borderColor: "var(--line)" }}>
        <ul className="grid gap-2 sm:grid-cols-3">
          <li>The server can only tighten limits.</li>
          <li>Money moves only to recipients that finished their wait.</li>
          <li>Daily limit is checked by the program, not by us.</li>
        </ul>
        <p className="muted mt-3">Demo on devnet. The program upgrade key is held by the team.</p>
      </footer>
    </div>
  );
}

function WalletCard({ status, snap, now }: { status: ChainStatus; snap: ReturnType<typeof useChain>["snap"]; now: number }) {
  const v = snap?.vault ?? null;
  const nowSec = Math.floor(now / 1000);
  return (
    <section aria-labelledby="wallet-h" className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="wallet-h" className="text-lg font-semibold">
          Demo wallet
        </h2>
        <span className="flex items-center gap-2 text-sm">
          <a className="link mono" href={explorerAddress(config.vault)} target="_blank" rel="noreferrer">
            {shortAddress(config.vault)}
          </a>
          <CopyButton value={config.vault} label="vault address" />
        </span>
      </div>

      {!snap && status === "loading" && <p className="muted mt-6">Reading devnet…</p>}
      {!snap && status === "reconnecting" && <p className="notice mt-6">Reconnecting to devnet…</p>}
      {snap && !v && <p className="notice mt-6">Vault not found on devnet</p>}

      {snap && v && (
        <>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3">
            <span className="num text-5xl font-bold sm:text-6xl" data-testid="balance">
              {formatAmount(snap.balance)}
            </span>
            <span className="text-xl font-medium">test USDC</span>
          </p>

          <div className="mt-4">
            {v.frozen ? (
              <p className="frozen" role="status">
                Frozen. No money can leave this wallet.
                {v.pinLocked && <span className="badge-locked ml-2">Locked</span>}
              </p>
            ) : (
              <p className="muted text-sm">
                <span aria-hidden className="dot" /> Active
              </p>
            )}
          </div>

          <Meter spent={v.spentInWindow} cap={v.dailyCap} windowStart={v.windowStart} nowSec={nowSec} ready={now > 0} />

          <div className="mt-6">
            <h3 className="font-semibold">Saved recipients</h3>
            <p className="muted text-sm">New recipients wait before they can be paid</p>
            {v.recipients.length === 0 && <p className="muted mt-3 text-sm">None yet.</p>}
            <ul className="mt-3 flex flex-col divide-y" style={{ borderColor: "var(--line)" }}>
              {[...v.recipients]
                .sort((a, b) => b.activatesAt - a.activatesAt)
                .map((r) => {
                  const s = recipientState(r.wallet, r.activatesAt, nowSec);
                  return (
                    <li key={r.wallet} className="flex items-center justify-between py-2" style={{ borderColor: "var(--line)" }}>
                      <span className="mono">{s.short}</span>
                      {now === 0 ? (
                        <span className="muted text-sm">…</span>
                      ) : s.active ? (
                        <span className="pill pill-ok">Active</span>
                      ) : (
                        <span className="pill pill-wait">
                          Waiting <span className="num">{s.countdown}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
            </ul>
          </div>
          {status === "reconnecting" && (
            <p className="notice mt-4 text-sm" role="status">
              Reconnecting. Showing the last data read from devnet.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Meter(p: { spent: bigint; cap: bigint; windowStart: number; nowSec: number; ready: boolean }) {
  const m = capMeter(p.spent, p.cap, p.windowStart, p.nowSec);
  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">Daily limit</h3>
        <span className="num text-sm" data-testid="cap">
          {p.ready ? `${formatAmount(m.spent)} of ${formatAmount(m.cap)} test USDC today` : "…"}
        </span>
      </div>
      <div
        className="meter mt-2"
        role="meter"
        aria-label="Spent today of the daily limit"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(m.pct)}
      >
        <div className="meter-fill" style={{ width: `${p.ready ? m.pct : 0}%` }} />
      </div>
      <p className="muted mt-1 text-sm">Enforced by the Solana program</p>
    </div>
  );
}

const TONE_LABEL: Record<FeedItem["tone"], string> = {
  sent: "Sent",
  rejected: "Rejected by the program",
  pending: "Recipient added",
  frozen: "Frozen",
  neutral: "Event",
};

function FeedEntry({ item, now, fresh }: { item: FeedItem; now: number; fresh: boolean }) {
  return (
    <li
      className={`entry entry-${item.tone}${fresh ? " feed-new" : ""}`}
      data-feed-id={item.id}
      data-sig={item.signature ?? ""}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="entry-kind">{TONE_LABEL[item.tone]}</span>
        <time className="muted text-sm" dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString()}>
          {now ? relativeTime(item.at, now) : ""}
        </time>
      </div>
      <p className="entry-title">{item.title}</p>
      {item.detail && <p className="text-sm">{item.detail}</p>}
      {item.signature && (
        <a className="link mt-1 inline-block text-sm" href={explorerTx(item.signature)} target="_blank" rel="noreferrer">
          {item.tone === "rejected" ? "View the failed transaction on Solana Explorer" : "View on Solana Explorer"}
        </a>
      )}
    </li>
  );
}

function ChainBadge({ status }: { status: ChainStatus }) {
  if (status === "reconnecting") return <span className="status status-warn">Reconnecting</span>;
  if (status === "loading") return <span className="status">Connecting</span>;
  return <span className="status status-ok">Reading devnet</span>;
}

function FeedBadge({ mode }: { mode: FeedMode }) {
  const text = { connecting: "Connecting", live: "Live", polling: "Updating every 3 s", paused: "Paused" }[mode];
  return <span className={`status ${mode === "live" ? "status-ok" : mode === "paused" ? "status-warn" : ""}`}>{text}</span>;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="copy"
      aria-label={`Copy full ${label}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}
