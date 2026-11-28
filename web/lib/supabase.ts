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

export async function latestFeed(limit = 30): Promise<FeedRow[]> {
  const { data, error } = await supabase()
    .from("feed_events")
    .select(FEED_COLUMNS)
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data as FeedRow[];
}
