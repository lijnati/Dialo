// The tool logic talks to the database and the chain only through these two interfaces, so tests can use fakes.

export type IntentStatus = "pending" | "submitting" | "submitted" | "confirmed" | "failed" | "rejected" | "expired";

export interface User {
  id: string;
  phone_hash: string; // hex of the 32-byte HMAC
  pin_hash: string;
  pin_salt: string;
  pin_attempts: number;
  locked_at: string | null;
}

export interface Contact {
  id: string;
  user_id: string;
  nickname_norm: string;
  nickname_display: string;
  wallet: string;
}

export interface Intent {
  id: string; // uuid, also the on-chain call_id
  user_id: string;
  kind: "send";
  recipient_wallet: string;
  recipient_display: string;
  amount_base_units: bigint;
  status: IntentStatus;
  signature: string | null;
  last_valid_block_height: number | null;
  error_code: string | null;
  expires_at: Date;
  created_at: Date;
  updated_at: Date;
}

export interface FeedEvent {
  kind: "send" | "rejected" | "add_recipient" | "freeze" | "locked";
  label: string;
  amount_display: string | null;
  signature: string | null;
  status: string;
}

export interface Store {
  getUserByPhoneHash(phoneHashHex: string): Promise<User | null>;
  getUserById(id: string): Promise<User | null>;
  listContacts(userId: string): Promise<Contact[]>;
  /** Atomic increment; sets locked_at when attempts reach `lockAt`. Returns the new state. */
  recordPinFailure(userId: string, lockAt: number): Promise<{ attempts: number; locked: boolean }>;
  /** Atomic reset to zero. Returns the count before the reset. */
  resetPinAttempts(userId: string): Promise<number>;
  createIntent(i: Omit<Intent, "created_at" | "updated_at">): Promise<Intent>;
  getIntent(id: string): Promise<Intent | null>;
  /**
   * One conditional UPDATE: applies `patch` only if status is in `from` (and, when given, the stored signature
   * equals `expectSignature`, null meaning "no signature yet"). Returns the updated row, or null if nothing matched.
   */
  transitionIntent(
    id: string,
    from: IntentStatus[],
    patch: Partial<Pick<Intent, "status" | "signature" | "last_valid_block_height" | "error_code">>,
    expectSignature?: string | null
  ): Promise<Intent | null>;
  listIntentsToSettle(olderThan: Date): Promise<Intent[]>;
  addFeedEvent(e: FeedEvent): Promise<void>;
}

export interface VaultState {
  frozen: boolean;
  dailyCap: bigint;
  spentInWindow: bigint;
  windowStart: number;
  failedPinCount: number;
  recipients: { wallet: string; activatesAt: number }[];
}

export interface BuiltTx {
  signature: string;
  lastValidBlockHeight: number;
  raw: Uint8Array;
}

/** A program (or token program) error code from a failed instruction; `name` comes from the IDL. */
export interface ProgramError {
  code: number;
  name: string;
}

export type SigStatus =
  | { state: "confirmed" }
  | { state: "failed"; error: ProgramError | null }
  | { state: "pending" } // seen by the cluster, not yet at confirmed
  | { state: "unknown" }; // not found

export class ChainError extends Error {
  constructor(public readonly program: ProgramError | null, message: string, public readonly lowBalance = false) {
    super(message);
  }
}

export interface ChainPort {
  vaultAddress(phoneHash: Buffer): string;
  getVault(phoneHash: Buffer): Promise<VaultState | null>;
  getBalance(phoneHash: Buffer): Promise<bigint>;
  /** Cluster unix time (block time of the latest slot), so window math does not depend on the server clock. */
  chainTime(): Promise<number>;
  getBlockHeight(): Promise<number>;
  buildTransfer(phoneHash: Buffer, recipient: string, amount: bigint, callId: Buffer): Promise<BuiltTx>;
  /**
   * Sends a signed tx. With preflight on, simulation failures come back as `{ rejected }` and nothing is sent.
   * Throws ChainError for network or fee-payer problems.
   */
  sendRaw(raw: Uint8Array, skipPreflight: boolean): Promise<{ rejected: ProgramError | null }>;
  getSignatureStatus(signature: string): Promise<SigStatus>;
  // Small operator actions: build, send and confirm. Throw ChainError on failure. Return the signature.
  reportPin(phoneHash: Buffer, ok: boolean): Promise<string>;
  freeze(phoneHash: Buffer): Promise<string>;
  addRecipient(phoneHash: Buffer, wallet: string): Promise<string>;
  operatorSol(): Promise<number>;
}
