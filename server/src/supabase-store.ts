import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Contact, FeedEvent, Intent, IntentStatus, Store, User } from "./ports";

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`db: ${r.error.message}`);
  return r.data;
}

const toIntent = (r: any): Intent => ({
  ...r,
  amount_base_units: BigInt(r.amount_base_units),
  last_valid_block_height: r.last_valid_block_height === null ? null : Number(r.last_valid_block_height),
  expires_at: new Date(r.expires_at),
  created_at: new Date(r.created_at),
  updated_at: new Date(r.updated_at),
});

export class SupabaseStore implements Store {
  readonly sb: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.sb = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async getUserByPhoneHash(phoneHashHex: string): Promise<User | null> {
    return check(await this.sb.from("users").select("*").eq("phone_hash", phoneHashHex).maybeSingle());
  }

  async getUserById(id: string): Promise<User | null> {
    return check(await this.sb.from("users").select("*").eq("id", id).maybeSingle());
  }

  async listContacts(userId: string): Promise<Contact[]> {
    return check(await this.sb.from("contacts").select("*").eq("user_id", userId)) ?? [];
  }

  async recordPinFailure(userId: string, lockAt: number) {
    const rows = check(await this.sb.rpc("record_pin_failure", { p_user_id: userId, p_lock_at: lockAt })) as any[];
    const r = rows[0];
    if (!r) throw new Error("db: user not found");
    return { attempts: r.attempts as number, locked: r.locked as boolean };
  }

  async resetPinAttempts(userId: string): Promise<number> {
    return (check(await this.sb.rpc("reset_pin_attempts", { p_user_id: userId })) as number | null) ?? 0;
  }

  async createIntent(i: Omit<Intent, "created_at" | "updated_at">): Promise<Intent> {
    const row = { ...i, amount_base_units: i.amount_base_units.toString(), expires_at: i.expires_at.toISOString() };
    return toIntent(check(await this.sb.from("intents").insert(row).select().single()));
  }

  async getIntent(id: string): Promise<Intent | null> {
    const r = check(await this.sb.from("intents").select("*").eq("id", id).maybeSingle());
    return r ? toIntent(r) : null;
  }

  async transitionIntent(
    id: string,
    from: IntentStatus[],
    patch: Partial<Pick<Intent, "status" | "signature" | "last_valid_block_height" | "error_code">>,
    expectSignature?: string | null
  ): Promise<Intent | null> {
    // A single UPDATE ... WHERE id AND status IN (...) [AND signature ...] RETURNING *: atomic in Postgres.
    let q = this.sb.from("intents").update(patch).eq("id", id).in("status", from);
    if (expectSignature === null) q = q.is("signature", null);
    else if (expectSignature !== undefined) q = q.eq("signature", expectSignature);
    const r = check(await q.select().maybeSingle());
    return r ? toIntent(r) : null;
  }

  async listIntentsToSettle(olderThan: Date): Promise<Intent[]> {
    const rows = check(
      await this.sb
        .from("intents")
        .select("*")
        .in("status", ["submitting", "submitted"])
        .lt("updated_at", olderThan.toISOString())
        .limit(50)
    );
    return (rows ?? []).map(toIntent);
  }

  async addFeedEvent(e: FeedEvent): Promise<void> {
    check(await this.sb.from("feed_events").insert(e));
  }
}
