import { randomUUID } from "crypto";
import { Writable } from "stream";
import { createLogger } from "../src/log";
import { hashPin } from "../src/pin";
import { phoneHash } from "../src/phone";
import {
  ChainError,
  type BuiltTx,
  type ChainPort,
  type Contact,
  type FeedEvent,
  type Intent,
  type IntentStatus,
  type ProgramError,
  type SigStatus,
  type Store,
  type User,
  type VaultState,
} from "../src/ports";
import { DialoService } from "../src/service";

export const HMAC_KEY = "dialo-test-hmac-key-0123456789abcdef";
export const PEPPER = "dialo-test-pepper-0123456789abcdef0";
export const TOOL_SECRET = "dialo-test-tool-secret-0123456789abc";
export const PHONE = "+251911234567";
export const PIN = "4821";
export const ABEBE = "9ZJUGyctG7yuMH13hnErnrhXZGTrB65ubGxEjVRaeFyW";
export const CHALTU = "E9yzJr6Psg7oYJTy17ciYWMWjD7AixMc4G2BNu3AwnEm";
export const OTHER = "2ded7Bxj8rVCGoMQRYVVmEYhjY3JxfDKLYa7xW11upFg";

/** Every log line written during the test run, to prove nothing sensitive leaks. */
export const logLines: string[] = [];
const sink = new Writable({
  write(chunk, _enc, cb) {
    logLines.push(chunk.toString());
    cb();
  },
});
export const log = createLogger(sink);

const err = (name: string, code: number): ProgramError => ({ code, name });

export class MemoryStore implements Store {
  users: User[] = [];
  contacts: Contact[] = [];
  intents = new Map<string, Intent>();
  feed: FeedEvent[] = [];

  async getUserByPhoneHash(h: string) {
    return structuredClone(this.users.find((u) => u.phone_hash === h) ?? null);
  }
  async getUserById(id: string) {
    return structuredClone(this.users.find((u) => u.id === id) ?? null);
  }
  async listContacts(userId: string) {
    return this.contacts.filter((c) => c.user_id === userId);
  }
  async recordPinFailure(userId: string, lockAt: number) {
    const u = this.users.find((x) => x.id === userId)!;
    u.pin_attempts += 1;
    if (u.pin_attempts >= lockAt && !u.locked_at) u.locked_at = new Date().toISOString();
    return { attempts: u.pin_attempts, locked: !!u.locked_at };
  }
  async resetPinAttempts(userId: string) {
    const u = this.users.find((x) => x.id === userId)!;
    const prev = u.pin_attempts;
    u.pin_attempts = 0;
    return prev;
  }
  async createIntent(i: Omit<Intent, "created_at" | "updated_at">) {
    const row = { ...i, created_at: new Date(), updated_at: new Date() };
    this.intents.set(i.id, row);
    return { ...row };
  }
  async getIntent(id: string) {
    const r = this.intents.get(id);
    return r ? { ...r } : null;
  }
  // Check-and-set with no await in between: atomic in a single-threaded runtime, like the SQL UPDATE.
  async transitionIntent(id: string, from: IntentStatus[], patch: Partial<Intent>, expectSignature?: string | null) {
    const r = this.intents.get(id);
    if (!r || !from.includes(r.status)) return null;
    if (expectSignature !== undefined && r.signature !== expectSignature) return null;
    Object.assign(r, patch, { updated_at: new Date() });
    return { ...r };
  }
  async listIntentsToSettle(olderThan: Date) {
    return [...this.intents.values()]
      .filter((i) => (i.status === "submitting" || i.status === "submitted") && i.updated_at < olderThan)
      .map((i) => ({ ...i }));
  }
  async addFeedEvent(e: FeedEvent) {
    this.feed.push(e);
  }
}

interface FakeTx {
  recipient: string;
  amount: bigint;
}

/** Mirrors the program's transfer checks closely enough to exercise every server path. */
export class FakeChain implements ChainPort {
  vault: VaultState = {
    frozen: false,
    dailyCap: 20_000_000n,
    spentInWindow: 0n,
    windowStart: 0,
    failedPinCount: 0,
    recipients: [{ wallet: ABEBE, activatesAt: 0 }],
  };
  balance = 100_000_000n;
  time = 1_800_000_000;
  height = 1000;
  built = new Map<string, FakeTx>();
  statuses = new Map<string, SigStatus>();
  sends: string[] = []; // signatures that reached sendRaw
  landed: string[] = []; // transfers that moved money
  calls: string[] = []; // operator actions (report_pin, freeze, add_recipient)
  /** When set, sent txs stay "pending" (or "unknown") instead of settling. */
  hold: "pending" | "unknown" | null = null;
  sendDelayMs = 0;
  private n = 0;

  vaultAddress() {
    return "VauLt1111111111111111111111111111111111111";
  }
  async getVault() {
    return structuredClone(this.vault);
  }
  async getBalance() {
    return this.balance;
  }
  async chainTime() {
    return this.time;
  }
  async getBlockHeight() {
    return this.height;
  }
  async buildTransfer(_h: Buffer, recipient: string, amount: bigint): Promise<BuiltTx> {
    const signature = `sig${++this.n}`;
    this.built.set(signature, { recipient, amount });
    return { signature, lastValidBlockHeight: this.height + 150, raw: Buffer.from(signature) };
  }
  private check(tx: FakeTx): ProgramError | null {
    const v = this.vault;
    if (v.frozen) return err("Frozen", 6001);
    const r = v.recipients.find((x) => x.wallet === tx.recipient);
    if (!r) return err("RecipientNotFound", 6003);
    if (this.time < r.activatesAt) return err("RecipientNotActive", 6004);
    if (this.time - v.windowStart >= 86_400) {
      v.windowStart = this.time;
      v.spentInWindow = 0n;
    }
    if (v.spentInWindow + tx.amount > v.dailyCap) return err("CapExceeded", 6008);
    if (tx.amount > this.balance) return err("InsufficientFunds", 1);
    return null;
  }
  async sendRaw(raw: Uint8Array, skipPreflight: boolean) {
    const sig = Buffer.from(raw).toString();
    if (this.sendDelayMs) await new Promise((r) => setTimeout(r, this.sendDelayMs));
    const tx = this.built.get(sig)!;
    const rejected = this.check(tx);
    if (rejected && !skipPreflight) return { rejected };
    this.sends.push(sig);
    if (this.hold) {
      this.statuses.set(sig, { state: this.hold } as SigStatus);
      return { rejected: null };
    }
    this.settle(sig, rejected);
    return { rejected: null };
  }
  /** Lands a held tx now (used by retry tests). */
  settle(sig: string, rejected = this.check(this.built.get(sig)!)) {
    if (rejected) {
      this.statuses.set(sig, { state: "failed", error: rejected });
      return;
    }
    const tx = this.built.get(sig)!;
    this.vault.spentInWindow += tx.amount;
    this.balance -= tx.amount;
    this.landed.push(sig);
    this.statuses.set(sig, { state: "confirmed" });
  }
  async getSignatureStatus(sig: string): Promise<SigStatus> {
    return this.statuses.get(sig) ?? { state: "unknown" };
  }
  async reportPin(_h: Buffer, ok: boolean) {
    this.calls.push(`report_pin(${ok})`);
    if (ok) this.vault.failedPinCount = 0;
    else if (++this.vault.failedPinCount >= 3) this.vault.frozen = true;
    return `rp${++this.n}`;
  }
  async freeze() {
    this.calls.push("freeze");
    this.vault.frozen = true;
    return `fz${++this.n}`;
  }
  async addRecipient(_h: Buffer, wallet: string) {
    this.calls.push("add_recipient");
    if (this.vault.frozen) throw new ChainError(err("Frozen", 6001), "Frozen");
    this.vault.recipients.push({ wallet, activatesAt: this.time + 3600 });
    return `ar${++this.n}`;
  }
  async operatorSol() {
    return 0.42;
  }
}

export const HASH = phoneHash(HMAC_KEY, PHONE);

export async function setup(opts: { demoShowRejections?: boolean } = {}) {
  const store = new MemoryStore();
  const chain = new FakeChain();
  const { hash, salt } = await hashPin(PIN, PEPPER);
  const userId = randomUUID();
  store.users.push({
    id: userId,
    phone_hash: HASH.toString("hex"),
    pin_hash: hash,
    pin_salt: salt,
    pin_attempts: 0,
    locked_at: null,
  });
  const contact = (nick: string, wallet: string) =>
    store.contacts.push({
      id: randomUUID(),
      user_id: userId,
      nickname_norm: nick.toLowerCase(),
      nickname_display: nick,
      wallet,
    });
  contact("Abebe", ABEBE);
  contact("Chaltu", CHALTU);
  contact("Sara Bekele", OTHER);
  contact("Sara Tesfaye", OTHER);
  const service = new DialoService({
    store,
    chain,
    log,
    pinPepper: PEPPER,
    demoShowRejections: opts.demoShowRejections ?? false,
    confirmWaitMs: 300,
    pollMs: 10,
    retryBaseMs: 1,
  });
  return { store, chain, service, userId };
}

/** Asserts no PIN, phone number or secret reached any log line in this worker. */
export function assertNoSecretsLogged(extra: string[] = []) {
  const all = logLines.join("");
  if (all.length === 0) throw new Error("expected some log output");
  for (const s of [PIN, PHONE, PHONE.slice(1), TOOL_SECRET, HMAC_KEY, PEPPER, ...extra]) {
    if (all.includes(s)) throw new Error(`log output contains a sensitive value (${s.length} chars)`);
  }
}
