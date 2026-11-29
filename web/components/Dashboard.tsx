"use client";
import { useMemo, useState, type KeyboardEvent } from "react";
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
import { PixelArt, type SpriteName } from "./pixel/PixelArt";
import { filledSegments } from "./pixel/segments";

const SEGMENTS = 20;

export default function Dashboard() {
  const problems = configProblems();
  if (problems.length) {
    return (
      <Shell chain="loading" feed="paused">
        <p className="dcard">Dashboard is not configured: {problems.join(", ")}.</p>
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
  const [tab, setTab] = useState<Tab>("wallet"); // tabs show below 1024 px; on desktop both panels show side by side
  if (ready && historyIds === null) setHistoryIds(new Set(feed.rows.map((r) => r.id))); // set-once during render

  return (
    <Shell chain={chain.status} feed={feed.mode}>
      <Tabs tab={tab} setTab={setTab} />
      <div className="dgrid">
        <WalletCard status={chain.status} snap={snap} now={now} active={tab === "wallet"} />
        <section
          aria-labelledby="feed-h"
          id="panel-activity"
          role="tabpanel"
          data-active={tab === "activity"}
          className="dcard flex flex-col"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="feed-h" className="h3">
              Activity
            </h3>
            <FeedBadge mode={feed.mode} />
          </div>
          {feed.mode === "paused" && (
            <p role="status" className="notice mt-3">
              Live updates paused, retrying. The wallet card still reads the chain directly.
            </p>
          )}
          <ol className="mt-4 flex flex-col gap-2.5" aria-live="polite">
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

type Tab = "wallet" | "activity";

/** Wallet and Activity as tabs on narrow screens (arrow keys move between them). Hidden at 1024 px and up. */
function Tabs({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const tabs: [Tab, string][] = [
    ["wallet", "Wallet"],
    ["activity", "Activity"],
  ];
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next: Tab = tab === "wallet" ? "activity" : "wallet";
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  return (
    <div className="dtabs" role="tablist" aria-label="Live view">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          id={`tab-${id}`}
          type="button"
          role="tab"
          className="dtab"
          aria-selected={tab === id}
          aria-controls={`panel-${id}`}
          tabIndex={tab === id ? 0 : -1}
          onClick={() => setTab(id)}
          onKeyDown={onKey}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The live section's own frame: program link and chain status. Page chrome lives in the landing page. */
function Shell({ chain, feed, children }: { chain: ChainStatus; feed: FeedMode; children: React.ReactNode }) {
  return (
    <div data-feed-mode={feed}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm">
        <span className="muted flex flex-wrap items-center gap-2">
          Program
          <a className="link mono" href={explorerAddress(config.programId)} target="_blank" rel="noreferrer">
            {shortAddress(config.programId)}
          </a>
          {config.programId && <CopyButton value={config.programId} label="program id" />}
        </span>
        <ChainBadge status={chain} />
      </div>
      {children}
    </div>
  );
}

function WalletCard(p: { status: ChainStatus; snap: ReturnType<typeof useChain>["snap"]; now: number; active: boolean }) {
  const { status, snap, now } = p;
  const v = snap?.vault ?? null;
  const nowSec = Math.floor(now / 1000);
  return (
    <section aria-labelledby="wallet-h" id="panel-wallet" role="tabpanel" data-active={p.active} className="dcard">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="wallet-h" className="h3">
          Demo wallet
        </h3>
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
            <span className="balance num" data-testid="balance">
              {formatAmount(snap.balance)}
            </span>
            <span className="text-xl font-medium">test USDC</span>
          </p>

          <div className="mt-4">
            {v.frozen ? (
              <p className="frozen" role="status">
                <PixelArt name="snowflake" scale={2} />
                Frozen. No money can leave this wallet.
                {v.pinLocked && <span className="badge-locked ml-2">Locked</span>}
              </p>
            ) : (
              <p className="active-state">
                <span aria-hidden className="live-dot" /> Active
              </p>
            )}
          </div>

          <Meter spent={v.spentInWindow} cap={v.dailyCap} windowStart={v.windowStart} nowSec={nowSec} ready={now > 0} />

          <div className="mt-6">
            <h4 className="font-semibold">Saved recipients</h4>
            <p className="muted text-sm">New recipients wait before they can be paid</p>
            {v.recipients.length === 0 && <p className="muted mt-3 text-sm">None yet.</p>}
            <ul className="mt-3 flex flex-col divide-y divide-[var(--rule)]">
              {[...v.recipients]
                .sort((a, b) => b.activatesAt - a.activatesAt)
                .map((r) => {
                  const s = recipientState(r.wallet, r.activatesAt, nowSec);
                  return (
                    <li key={r.wallet} className="flex items-center justify-between py-2.5">
                      <span className="mono">{s.short}</span>
                      {now === 0 ? (
                        <span className="muted text-sm">…</span>
                      ) : s.active ? (
                        <span className="pill pill-ok">
                          <PixelArt name="check" scale={2} /> Active
                        </span>
                      ) : (
                        <span className="pill pill-wait">
                          <PixelArt name="hourglass" scale={2} /> Waiting <span className="num mono">{s.countdown}</span>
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
  const on = p.ready ? filledSegments(m.spent, m.cap, SEGMENTS) : 0;
  const text = `${formatAmount(m.spent)} of ${formatAmount(m.cap)} test USDC today`;
  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-semibold">Daily limit</h4>
        <span className="num text-sm" data-testid="cap">
          {p.ready ? text : "…"}
        </span>
      </div>
      <div
        className="seg-meter"
        role="meter"
        aria-label="Spent today of the daily limit"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(m.pct)}
        aria-valuetext={p.ready ? text : undefined}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span key={i} className="seg" data-on={i < on} />
        ))}
      </div>
      <p className="muted mt-1.5 text-sm">Enforced by the Solana program</p>
    </div>
  );
}

const TONE_ICON: Record<FeedItem["tone"], SpriteName> = {
  sent: "check",
  rejected: "shield",
  pending: "hourglass",
  frozen: "snowflake",
  neutral: "check",
};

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
      <span className="entry-ico">
        <PixelArt name={TONE_ICON[item.tone]} scale={2} label={TONE_LABEL[item.tone]} />
      </span>
      <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="entry-kind" aria-hidden>
          {TONE_LABEL[item.tone]}
        </span>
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
      </div>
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
  return (
    <span className={`status ${mode === "live" ? "status-ok" : mode === "paused" ? "status-warn" : ""}`}>
      {mode === "live" && <span aria-hidden className="live-dot" />}
      {text}
    </span>
  );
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
