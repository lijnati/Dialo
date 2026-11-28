// Anon, read-only client. RLS lets anon select feed_events and nothing else (supabase/migrations M2).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "./config";
import type { FeedRow } from "./format";

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  client ??= createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export const FEED_COLUMNS = "id, kind, label, amount_display, signature, status, created_at";

/** PostgREST or-filter: the vault's own signatures, or a label naming the vault (locked/freeze rows). */
export function vaultFeedFilter(signatures: ReadonlySet<string>, vaultShort: string): string {
  const sigs = [...signatures].filter((x) => /^[1-9A-HJ-NP-Za-km-z]{32,88}$/.test(x)).slice(0, 100);
  const filters = [`label.like.*${vaultShort}*`];
  if (sigs.length) filters.push(`signature.in.(${sigs.join(",")})`);
  return filters.join(",");
}

/** The vault's newest rows. Selected by vault, so other vaults' activity cannot push them out of the window. */
export async function vaultFeedRows(signatures: ReadonlySet<string>, vaultShort: string, limit = 30): Promise<FeedRow[]> {
  const { data, error } = await supabase()
    .from("feed_events")
    .select(FEED_COLUMNS)
    .or(vaultFeedFilter(signatures, vaultShort))
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data as FeedRow[];
}
