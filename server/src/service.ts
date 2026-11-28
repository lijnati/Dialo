import { randomUUID } from "crypto";
import { formatAmount, parseAmount } from "./amount";
import { matchContact, normalizeNickname } from "./contacts";
import type { Logger } from "./log";
import { verifyPin } from "./pin";
import { ChainError, type ChainPort, type Intent, type ProgramError, type Store, type User } from "./ports";

export const PIN_LOCKOUT = 3; // matches the program's PIN_LOCKOUT
export const INTENT_TTL_MS = 120_000;
const WINDOW_SECS = 86_400;

export interface ToolResult {
  ok: boolean;
  code: string;
  say: string;
  data?: Record<string, unknown>;
}

export interface ServiceDeps {
  store: Store;
  chain: ChainPort;
  log: Logger;
  pinPepper: string;
  demoShowRejections: boolean;
  now?: () => Date;
  confirmWaitMs?: number;
  pollMs?: number;
  retryBaseMs?: number;
}

const ok = (code: string, say: string, data?: Record<string, unknown>): ToolResult => ({ ok: true, code, say, data });
const fail = (code: string, say: string, data?: Record<string, unknown>): ToolResult => ({
  ok: false,
  code,
  say,
  data,
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Confirmation poll interval. 250 ms (was 500) cuts the confirm-to-feed-row delay; one getSignatureStatus per poll. */
export const DEFAULT_POLL_MS = 250;

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const shortWallet = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;
const uuidBytes = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");

function humanize(secs: number): string {
  if (secs < 90) return `${Math.max(secs, 1)} seconds`;
  if (secs < 5400) return `${Math.round(secs / 60)} minutes`;
  return `${Math.round(secs / 3600)} hours`;
}

const UNKNOWN_CALLER = fail("unknown_caller", "This number is not set up with Dialo yet.");
const NETWORK_BUSY = fail("network_busy", "The network is busy right now. Please try again in a moment.");
const LOCKED = fail("locked", "This wallet is locked after too many wrong PINs, and it has been frozen for safety.");

/** Runs fire-and-retry chain actions (PIN reports, lockout freeze) in order, off the request path. */
export class ChainQueue {
  private tail: Promise<void> = Promise.resolve();
  constructor(private log: Logger, private baseMs = 1000, private tries = 5) {}

  push(label: string, fn: () => Promise<string>): void {
    this.tail = this.tail.then(async () => {
      for (let i = 1; i <= this.tries; i++) {
        try {
          const sig = await fn();
          this.log.info({ action: label, signature: sig }, "chain action confirmed");
          return;
        } catch (e) {
          this.log.warn({ action: label, attempt: i, err: (e as Error).message }, "chain action failed");
          if (i < this.tries) await sleep(this.baseMs * 2 ** (i - 1));
        }
      }
      this.log.error({ action: label }, "chain action gave up");
    });
  }

  /** Resolves when everything queued so far has finished. */
  idle(): Promise<void> {
    return this.tail;
  }
}

export class DialoService {
  readonly queue: ChainQueue;
  private locks = new Map<string, Promise<unknown>>();
  private now: () => Date;

  constructor(private d: ServiceDeps) {
    this.queue = new ChainQueue(d.log, d.retryBaseMs ?? 1000);
    this.now = d.now ?? (() => new Date());
  }

  // ---------- tools ----------

  async getBalance(hash: Buffer): Promise<ToolResult> {
    const user = await this.user(hash);
    if (!user) return UNKNOWN_CALLER;
    return this.chainSafe(async () => {
      const bal = formatAmount(await this.d.chain.getBalance(hash));
      return ok("balance", `Your balance is ${bal} test USDC.`, { balance: bal });
    });
  }

  async prepareSend(hash: Buffer, recipientName: string, amountText: string): Promise<ToolResult> {
    const user = await this.user(hash);
    if (!user) return UNKNOWN_CALLER;
    if (user.locked_at) return LOCKED;
    const amount = parseAmount(amountText);
    if (amount === null) {
      return fail("invalid_amount", "I need an amount above zero, like 5 or 2.50. Please say the amount again.");
    }
    const resolved = await this.resolveContact(user, recipientName);
    if ("result" in resolved) return resolved.result;
    // No cap check here: the program is the only source of truth for the daily limit.
    const intent = await this.d.store.createIntent({
      id: randomUUID(),
      user_id: user.id,
      kind: "send",
      recipient_wallet: resolved.wallet,
      recipient_display: resolved.display,
      amount_base_units: amount,
      status: "pending",
      signature: null,
      last_valid_block_height: null,
      error_code: null,
      expires_at: new Date(this.now().getTime() + INTENT_TTL_MS),
    });
    const amt = formatAmount(amount);
    return ok("confirm_required", `Send ${amt} test USDC to ${resolved.display}? Enter your PIN to confirm.`, {
      intent_id: intent.id,
      amount: amt,
      recipient: resolved.display,
      expires_in_seconds: INTENT_TTL_MS / 1000,
    });
  }

  async confirmSend(hash: Buffer, intentId: string, pin: string): Promise<ToolResult> {
    const first = await this.user(hash);
    if (!first) return UNKNOWN_CALLER;
    // One PIN check at a time per user, so a second attempt never races the first one's counter update.
    return this.withLock(first.id, () => this.chainSafe(() => this.confirmLocked(hash, first, intentId, pin)));
  }

  private async confirmLocked(hash: Buffer, first: User, intentId: string, pin: string): Promise<ToolResult> {
    {
      const intent = await this.d.store.getIntent(intentId);
      if (!intent || intent.user_id !== first.id) {
        return fail("intent_not_found", "I couldn't find that payment. Let's start it again.");
      }
      // Already handled: report its state; no PIN needed and nothing is sent.
      if (intent.status !== "pending") return this.describe(hash, intent);
      if (intent.expires_at.getTime() <= this.now().getTime()) {
        await this.d.store.transitionIntent(intent.id, ["pending"], { status: "expired" });
        return fail("intent_expired", "That payment request timed out. Please ask again.");
      }
      const user = (await this.user(hash))!;
      if (user.locked_at) return LOCKED;

      if (!(await verifyPin(pin, user.pin_hash, user.pin_salt, this.d.pinPepper))) {
        const r = await this.d.store.recordPinFailure(user.id, PIN_LOCKOUT);
        this.queue.push("report_pin(false)", () => this.d.chain.reportPin(hash, false));
        if (r.locked) {
          // The third report already freezes on chain; this explicit freeze covers a report that was lost.
          this.queue.push("freeze", () => this.d.chain.freeze(hash));
          await this.feed({
            kind: "locked",
            label: `vault ${shortWallet(this.d.chain.vaultAddress(hash))} locked`,
            status: "frozen",
          });
          return LOCKED;
        }
        const left = PIN_LOCKOUT - r.attempts;
        return fail("wrong_pin", `That PIN is not right. You have ${left} ${left === 1 ? "try" : "tries"} left.`, {
          attempts_left: left,
        });
      }
      const before = await this.d.store.resetPinAttempts(user.id);
      if (before > 0) this.queue.push("report_pin(true)", () => this.d.chain.reportPin(hash, true));

      // The single atomic claim: only one caller can move pending -> submitting.
      const claimed = await this.d.store.transitionIntent(intent.id, ["pending"], { status: "submitting" });
      if (!claimed) return this.describe(hash, (await this.d.store.getIntent(intent.id))!);
      return this.execute(hash, claimed, true);
    }
  }

  async addRecipient(hash: Buffer, recipientName: string): Promise<ToolResult> {
    const user = await this.user(hash);
    if (!user) return UNKNOWN_CALLER;
    const resolved = await this.resolveContact(user, recipientName);
    if ("result" in resolved) return resolved.result;
    return this.chainSafe(async () => {
      const vault = await this.d.chain.getVault(hash);
      if (!vault) return UNKNOWN_CALLER;
      const t = await this.d.chain.chainTime();
      const existing = vault.recipients.find((r) => r.wallet === resolved.wallet);
      if (existing) return this.recipientStatus(resolved.display, existing.activatesAt - t, null);
      try {
        const sig = await this.d.chain.addRecipient(hash, resolved.wallet);
        const after = await this.d.chain.getVault(hash);
        const r = after?.recipients.find((x) => x.wallet === resolved.wallet);
        await this.feed({
          kind: "add_recipient",
          label: `recipient ${shortWallet(resolved.wallet)} added`,
          signature: sig,
          status: "pending",
        });
        return this.recipientStatus(resolved.display, (r?.activatesAt ?? t) - (await this.d.chain.chainTime()), sig);
      } catch (e) {
        if (e instanceof ChainError && e.program) {
          if (e.program.name === "Frozen") return this.walletFrozen();
          if (e.program.name === "RecipientListFull") {
            return fail("recipient_list_full", "Your approved list is full. Remove someone first.");
          }
        }
        throw e;
      }
    });
  }

  async freezeWallet(hash: Buffer): Promise<ToolResult> {
    const user = await this.user(hash);
    if (!user) return UNKNOWN_CALLER;
    return this.chainSafe(async () => {
      const sig = await this.d.chain.freeze(hash);
      await this.feed({
        kind: "freeze",
        label: `vault ${shortWallet(this.d.chain.vaultAddress(hash))} frozen`,
        signature: sig,
        status: "frozen",
      });
      return ok("frozen", "Your wallet is frozen. No money can leave it until you unfreeze it.", {
        signature: sig,
        explorer: explorerTx(sig),
      });
    });
  }

  // ---------- send lifecycle ----------

  /** Builds, persists the signature, then sends. `wait` polls up to confirmWaitMs for a final answer. */
  private async execute(hash: Buffer, intent: Intent, wait: boolean): Promise<ToolResult> {
    let built;
    try {
      built = await this.d.chain.buildTransfer(
        hash,
        intent.recipient_wallet,
        intent.amount_base_units,
        uuidBytes(intent.id)
      );
    } catch (e) {
      this.d.log.warn({ intent: intent.id, err: (e as Error).message }, "build failed, nothing sent");
      await this.d.store.transitionIntent(intent.id, ["submitting"], { status: "failed", error_code: "network_busy" });
      return NETWORK_BUSY;
    }
    // Signature and expiry height are stored before the tx leaves this process (no blind resends later).
    const saved = await this.d.store.transitionIntent(
      intent.id,
      ["submitting"],
      { status: "submitted", signature: built.signature, last_valid_block_height: built.lastValidBlockHeight },
      null
    );
    if (!saved) return this.describe(hash, (await this.d.store.getIntent(intent.id))!);
    return this.send(hash, saved, built.raw, wait);
  }

  private async send(hash: Buffer, intent: Intent, raw: Uint8Array, wait: boolean): Promise<ToolResult> {
    try {
      const { rejected } = await this.d.chain.sendRaw(raw, this.d.demoShowRejections);
      if (rejected) return this.finishRejected(hash, intent, rejected);
    } catch (e) {
      if (e instanceof ChainError) {
        // The node refused it, so it was never forwarded: safe to fail it.
        this.d.log.warn({ intent: intent.id, err: e.message, low_balance: e.lowBalance }, "send refused");
        await this.d.store.transitionIntent(
          intent.id,
          ["submitted"],
          { status: "failed", error_code: "network_busy" },
          intent.signature
        );
        return { ...NETWORK_BUSY, data: { low_balance: e.lowBalance } };
      }
      // Timeout or connection drop: it may have landed. Polling (or the reconciler) finds out.
      this.d.log.warn({ intent: intent.id, err: (e as Error).message }, "send outcome unknown");
    }
    if (!wait) return this.processing();
    const deadline = Date.now() + (this.d.confirmWaitMs ?? 8000);
    while (Date.now() < deadline) {
      try {
        const r = await this.checkSubmitted(hash, intent);
        if (r) return r;
      } catch (e) {
        this.d.log.warn({ intent: intent.id, err: (e as Error).message }, "status poll failed");
      }
      await sleep(this.d.pollMs ?? DEFAULT_POLL_MS);
    }
    return this.processing();
  }

  /** Settles a submitted intent if the chain has a final answer; null if still in flight. */
  private async checkSubmitted(hash: Buffer, intent: Intent): Promise<ToolResult | null> {
    const st = await this.d.chain.getSignatureStatus(intent.signature!);
    if (st.state === "confirmed") return this.finishConfirmed(hash, intent);
    if (st.state === "failed") {
      return this.finishRejected(hash, intent, st.error ?? { code: -1, name: "Unknown" });
    }
    return null;
  }

  private async finishConfirmed(hash: Buffer, intent: Intent): Promise<ToolResult> {
    const done = await this.d.store.transitionIntent(
      intent.id,
      ["submitted"],
      { status: "confirmed" },
      intent.signature
    );
    if (!done) return this.describe(hash, (await this.d.store.getIntent(intent.id))!);
    await this.feed({
      kind: "send",
      label: `sent to ${shortWallet(intent.recipient_wallet)}`,
      amount_display: `${formatAmount(intent.amount_base_units)} test USDC`,
      signature: intent.signature,
      status: "confirmed",
    });
    return this.describe(hash, done);
  }

  private async finishRejected(hash: Buffer, intent: Intent, err: ProgramError): Promise<ToolResult> {
    const done = await this.d.store.transitionIntent(
      intent.id,
      ["submitted"],
      { status: "rejected", error_code: err.name },
      intent.signature
    );
    if (!done) return this.describe(hash, (await this.d.store.getIntent(intent.id))!);
    await this.feed({
      kind: "rejected",
      label: `rejected: ${err.name}`,
      amount_display: `${formatAmount(intent.amount_base_units)} test USDC`,
      // With preflight on, the rejected tx never landed, so there is no signature to show.
      signature: this.d.demoShowRejections ? intent.signature : null,
      status: "rejected",
    });
    return this.describe(hash, done);
  }

  /** The stable answer for an intent that is no longer pending. Safe to call repeatedly. */
  private async describe(hash: Buffer, i: Intent): Promise<ToolResult> {
    const amt = formatAmount(i.amount_base_units);
    const sigData = i.signature ? { signature: i.signature, explorer: explorerTx(i.signature) } : {};
    switch (i.status) {
      case "confirmed":
        return ok("sent", `Sent ${amt} test USDC to ${i.recipient_display}.`, { intent_id: i.id, ...sigData });
      case "rejected": {
        const r = await this.mapRejection(hash, i);
        const landed = this.d.demoShowRejections ? sigData : {};
        return { ...r, data: { ...r.data, intent_id: i.id, ...landed } };
      }
      case "expired":
        return fail("intent_expired", "That payment request timed out. Please ask again.", { intent_id: i.id });
      case "failed":
        return { ...NETWORK_BUSY, data: { intent_id: i.id } };
      default:
        return this.processing(i.id);
    }
  }

  /** Program error (by IDL name) to a domain code with the numbers the caller needs. */
  private async mapRejection(hash: Buffer, i: Intent): Promise<ToolResult> {
    switch (i.error_code) {
      case "CapExceeded": {
        const [vault, t] = await Promise.all([this.d.chain.getVault(hash), this.d.chain.chainTime()]);
        const spent = vault && t - vault.windowStart < WINDOW_SECS ? vault.spentInWindow : 0n;
        const remaining = vault ? (vault.dailyCap > spent ? vault.dailyCap - spent : 0n) : 0n;
        const rem = formatAmount(remaining);
        return fail(
          "daily_limit_reached",
          remaining > 0n
            ? `That is over your daily limit. You can send up to ${rem} more test USDC today.`
            : "You have reached your daily limit. You can send again tomorrow.",
          { remaining: rem }
        );
      }
      case "RecipientNotActive": {
        const [vault, t] = await Promise.all([this.d.chain.getVault(hash), this.d.chain.chainTime()]);
        const r = vault?.recipients.find((x) => x.wallet === i.recipient_wallet);
        const left = Math.max((r?.activatesAt ?? t) - t, 0);
        return fail(
          "recipient_pending",
          `${i.recipient_display} is still pending. You can send to them in about ${humanize(left)}.`,
          {
            seconds_left: left,
          }
        );
      }
      case "RecipientNotFound":
        return fail(
          "recipient_unknown",
          `${i.recipient_display} is not on your approved list yet. Ask me to add them first.`
        );
      case "Frozen":
        return this.walletFrozen();
      case "InvalidAmount":
        return fail("invalid_amount", "That amount is not valid.");
      case "InsufficientFunds":
        return fail("insufficient_funds", "You don't have enough test USDC for that.");
      default:
        return fail("transfer_rejected", "The payment was rejected. No money moved.", { reason: i.error_code });
    }
  }

  // ---------- reconciler ----------

  /** Settles submitting/submitted intents untouched for 10 s. Runs on boot and every 30 s. */
  async reconcile(): Promise<void> {
    const stale = await this.d.store.listIntentsToSettle(new Date(this.now().getTime() - 10_000));
    for (const i of stale) {
      try {
        await this.settle(i);
      } catch (e) {
        this.d.log.warn({ intent: i.id, err: (e as Error).message }, "reconcile failed");
      }
    }
  }

  private async settle(i: Intent): Promise<void> {
    const user = await this.d.store.getUserById(i.user_id);
    if (!user) return;
    const hash = Buffer.from(user.phone_hash, "hex");
    const expired = i.expires_at.getTime() <= this.now().getTime();
    if (i.status === "submitting") {
      // No signature stored means nothing was ever sent.
      if (expired)
        await this.d.store.transitionIntent(i.id, ["submitting"], { status: "failed", error_code: "abandoned" }, null);
      else await this.execute(hash, i, false);
      return;
    }
    if (await this.checkSubmitted(hash, i)) return;
    const st = await this.d.chain.getSignatureStatus(i.signature!);
    if (st.state !== "unknown") return; // seen by the cluster, still confirming
    // Only rebuild once the old blockhash can no longer land AND the old signature is not found.
    if ((await this.d.chain.getBlockHeight()) <= (i.last_valid_block_height ?? Number.MAX_SAFE_INTEGER)) return;
    if (expired) {
      await this.d.store.transitionIntent(
        i.id,
        ["submitted"],
        { status: "failed", error_code: "dropped" },
        i.signature
      );
      return;
    }
    const built = await this.d.chain.buildTransfer(hash, i.recipient_wallet, i.amount_base_units, uuidBytes(i.id));
    const saved = await this.d.store.transitionIntent(
      i.id,
      ["submitted"],
      { signature: built.signature, last_valid_block_height: built.lastValidBlockHeight },
      i.signature
    );
    if (saved) await this.send(hash, saved, built.raw, false);
  }

  // ---------- helpers ----------

  private user(hash: Buffer): Promise<User | null> {
    return this.d.store.getUserByPhoneHash(hash.toString("hex"));
  }

  private async resolveContact(
    user: User,
    name: string
  ): Promise<{ wallet: string; display: string } | { result: ToolResult }> {
    const norm = normalizeNickname(name);
    const unknown = { result: fail("recipient_unknown", "I don't know that contact. Please say the name again.") };
    if (!norm) return unknown;
    const m = matchContact(await this.d.store.listContacts(user.id), norm);
    if (m.kind === "none") return unknown;
    if (m.kind === "ambiguous") {
      const names = m.options.map((c) => c.nickname_display);
      return { result: fail("ambiguous_contact", `Did you mean ${names.join(" or ")}?`, { options: names }) };
    }
    return { wallet: m.contact.wallet, display: m.contact.nickname_display };
  }

  private recipientStatus(display: string, secsLeft: number, sig: string | null): ToolResult {
    const extra = sig ? { signature: sig, explorer: explorerTx(sig) } : {};
    if (secsLeft <= 0) return ok("recipient_active", `${display} is already on your approved list.`, extra);
    return ok(
      "recipient_pending",
      `${display} is added. For your safety you can send to them in about ${humanize(secsLeft)}.`,
      {
        seconds_left: secsLeft,
        ...extra,
      }
    );
  }

  private walletFrozen(): ToolResult {
    return fail("wallet_frozen", "Your wallet is frozen, so no money can be sent right now.");
  }

  private processing(intentId?: string): ToolResult {
    return fail(
      "processing",
      "Your payment is still confirming. I'll have the result in a moment.",
      intentId ? { intent_id: intentId } : undefined
    );
  }

  private async chainSafe(fn: () => Promise<ToolResult>): Promise<ToolResult> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ChainError) {
        this.d.log.warn({ err: e.message, low_balance: e.lowBalance }, "chain call failed");
        return { ...NETWORK_BUSY, data: { low_balance: e.lowBalance } };
      }
      throw e;
    }
  }

  private async feed(e: Partial<Parameters<Store["addFeedEvent"]>[0]> & { kind: any; label: string; status: string }) {
    try {
      await this.d.store.addFeedEvent({ amount_display: null, signature: null, ...e });
    } catch (err) {
      this.d.log.warn({ err: (err as Error).message }, "feed event not written");
    }
  }

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const settled = run.then(
      () => undefined,
      () => undefined
    );
    this.locks.set(key, settled);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === settled) this.locks.delete(key);
    }
  }
}
