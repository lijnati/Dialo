"use client";
import { Connection, PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchSignatures, fetchVaultState, type VaultState } from "@/lib/chain";
import { config } from "@/lib/config";
import { shortAddress, type FeedRow } from "@/lib/format";
import { supabase, vaultFeedRows } from "@/lib/supabase";

const CHAIN_POLL_MS = 4000;
const FEED_POLL_MS = 3000;
const REALTIME_DEADLINE_MS = 5000;

/** Ticks every second; 0 until mounted so server and client render the same first frame. */
export function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const t = () => setNow(Date.now());
    t();
    const id = setInterval(t, 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export type ChainStatus = "loading" | "ok" | "reconnecting";
export type ChainSnapshot = VaultState & { signatures: ReadonlySet<string> };

/**
 * Polls devnet every 4 s. refresh() (called on every new feed row) fetches the vault's signatures at once, so the
 * row can be attributed and shown without waiting for the slower balance read. On failure the last good data stays.
 */
export function useChain() {
  const [state, setState] = useState<VaultState | null>(null);
  const [sigs, setSigs] = useState<ReadonlySet<string> | null>(null);
  const [status, setStatus] = useState<ChainStatus>("loading");
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    const conn = new Connection(config.rpcUrl, "confirmed");
    const vault = new PublicKey(config.vault);
    const mint = new PublicKey(config.mint);
    const program = new PublicKey(config.programId);
    let alive = true;

    // Vault state: one request at a time, coalescing calls that arrive meanwhile.
    let busy = false;
    let again = false;
    const runState = async (): Promise<void> => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        const s = await fetchVaultState(conn, vault, mint, program);
        if (alive) {
          setState(s);
          setStatus("ok");
        }
      } catch {
        if (alive) setStatus("reconnecting");
      } finally {
        busy = false;
        if (again && alive) {
          again = false;
          void runState();
        }
      }
    };

    // Signatures: every call starts at once; only a newer answer replaces an older one.
    let issued = 0;
    let applied = 0;
    const runSigs = async () => {
      const n = ++issued;
      try {
        const s = await fetchSignatures(conn, vault);
        if (alive && n > applied) {
          applied = n;
          setSigs(s);
        }
      } catch {
        if (alive) setStatus("reconnecting");
      }
    };

    const all = () => {
      void runSigs();
      void runState();
    };
    refreshRef.current = all;
    all();
    const id = setInterval(all, CHAIN_POLL_MS);
    // Push on vault changes (frozen, spent, recipients) when the RPC websocket works; the poll covers it otherwise.
    const sub = conn.onAccountChange(vault, () => all(), { commitment: "confirmed" });
    return () => {
      alive = false;
      clearInterval(id);
      void conn.removeAccountChangeListener(sub).catch(() => undefined);
    };
  }, []);

  const refresh = useCallback(() => refreshRef.current(), []);
  const snap = useMemo<ChainSnapshot | null>(() => (state && sigs ? { ...state, signatures: sigs } : null), [state, sigs]);
  return { snap, status, refresh };
}

export type FeedMode = "connecting" | "live" | "polling" | "paused";

/**
 * The vault's latest 30 rows (selected by the vault's own signatures, so other vaults' activity cannot push them out),
 * then Realtime inserts; falls back to 3 s polling if Realtime is not up within 5 s or drops. Waits for the first
 * signature list from the chain before loading.
 */
export function useFeed(onNew: () => void, signatures: ReadonlySet<string> | null) {
  const [rows, setRows] = useState<FeedRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<FeedMode>("connecting");
  const onNewRef = useRef(onNew);
  const sigsRef = useRef(signatures);
  const loadRef = useRef<() => void>(() => {});
  useEffect(() => {
    onNewRef.current = onNew;
  }, [onNew]);
  useEffect(() => {
    const had = sigsRef.current;
    sigsRef.current = signatures;
    if (signatures && (!had || signatures.size !== had.size)) loadRef.current(); // first list, or new txs
  }, [signatures]);

  useEffect(() => {
    let alive = true;
    let live = false;
    let poll: ReturnType<typeof setInterval> | null = null;

    const seen = new Set<number>();
    /** Returns true when at least one row is new. */
    const merge = (incoming: FeedRow[]): boolean => {
      const fresh = incoming.filter((r) => !seen.has(r.id));
      if (!fresh.length) return false;
      for (const r of fresh) seen.add(r.id);
      setRows((prev) => [...prev, ...fresh].sort((a, b) => b.id - a.id).slice(0, 500));
      return true;
    };

    /** Returns null on failure, else whether anything new arrived. */
    const load = async (): Promise<boolean | null> => {
      const sigs = sigsRef.current;
      if (!sigs) return false; // not yet known; the signatures effect calls load again
      try {
        const latest = await vaultFeedRows(sigs, shortAddress(config.vault), 30);
        if (!alive) return false;
        const added = merge(latest);
        setLoaded(true);
        if (!live) setMode(poll ? "polling" : "connecting");
        return added;
      } catch {
        if (alive && !live) setMode("paused");
        return null;
      }
    };

    let first = true;
    const tick = async () => {
      if ((await load()) && !first) onNewRef.current();
    };
    const startPolling = () => {
      if (poll || !alive) return;
      setMode("polling");
      poll = setInterval(() => void tick(), FEED_POLL_MS);
    };
    const stopPolling = () => {
      if (poll) clearInterval(poll);
      poll = null;
    };

    loadRef.current = () =>
      void load().then((r) => {
        if (r === null) startPolling();
        else if (r && !first) onNewRef.current();
        if (r !== false || sigsRef.current) first = false;
      });
    loadRef.current();

    const sb = supabase();
    const channel = sb
      .channel("feed_events_inserts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "feed_events" }, (p) => {
        if (merge([p.new as FeedRow])) onNewRef.current();
      })
      .subscribe((status) => {
        if (!alive) return;
        if (status === "SUBSCRIBED") {
          live = true;
          stopPolling();
          setMode("live");
          void load().then((added) => added && !first && onNewRef.current()); // rows inserted while connecting
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          live = false;
          startPolling();
        }
      });
    const deadline = setTimeout(() => {
      if (!live) startPolling();
    }, REALTIME_DEADLINE_MS);

    return () => {
      alive = false;
      clearTimeout(deadline);
      stopPolling();
      void sb.removeChannel(channel);
    };
  }, []);

  return { rows, loaded, mode };
}
