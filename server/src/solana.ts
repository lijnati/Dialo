import { AnchorProvider, BN, Program, utils, Wallet, type Idl } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SendTransactionError,
  SYSVAR_CLOCK_PUBKEY,
  Transaction,
  VersionedTransaction,
  type TransactionError,
  type TransactionInstruction,
} from "@solana/web3.js";
import { readFileSync } from "fs";
import path from "path";
import { ChainError, type BuiltTx, type ChainPort, type ProgramError, type SigStatus, type VaultState } from "./ports";

// server/src or server/dist -> repo root idl/ (read only).
const IDL_DIR = path.resolve(__dirname, "../../idl");
export const IDL = JSON.parse(readFileSync(path.join(IDL_DIR, "dialo.json"), "utf8")) as Idl & {
  errors: { code: number; name: string }[];
};
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const CU_LIMIT = 100_000;
const TOKEN_INSUFFICIENT_FUNDS = 1;

/** Maps an instruction error to an IDL error name by code, never by message text. */
export function programErrorFrom(err: TransactionError | null): ProgramError | null {
  if (!err || typeof err !== "object" || !("InstructionError" in err)) return null;
  const detail = (err as { InstructionError: [number, unknown] }).InstructionError[1];
  if (!detail || typeof detail !== "object" || !("Custom" in detail)) return null;
  const code = (detail as { Custom: number }).Custom;
  const known = IDL.errors.find((e) => e.code === code);
  if (known) return { code, name: known.name };
  return { code, name: code === TOKEN_INSUFFICIENT_FUNDS ? "InsufficientFunds" : `Custom${code}` };
}

/** Clock sysvar layout: slot u64, epoch_start_timestamp i64, epoch u64, leader_schedule_epoch u64, unix_timestamp i64. */
export function clockUnixTimestamp(data: Uint8Array): number {
  if (data.length < 40) throw new Error("not a Clock sysvar account");
  return Number(Buffer.from(data.buffer, data.byteOffset, data.byteLength).readBigInt64LE(32));
}

const isFeePayerProblem = (err: unknown) =>
  /InsufficientFundsForFee|AccountNotFound|insufficient lamports/i.test(JSON.stringify(err));

export class SolanaChain implements ChainPort {
  readonly conn: Connection;
  readonly program: Program;
  readonly operator: Keypair;
  private configPda: PublicKey;
  private mint!: PublicKey;

  constructor(rpcUrl: string, operatorSecret: Uint8Array) {
    this.conn = new Connection(rpcUrl, "confirmed");
    this.operator = Keypair.fromSecretKey(operatorSecret);
    this.program = new Program(
      IDL,
      new AnchorProvider(this.conn, new Wallet(this.operator), { commitment: "confirmed" })
    );
    this.configPda = PublicKey.findProgramAddressSync([Buffer.from("config")], this.program.programId)[0];
  }

  /** Refuses to start against a non-devnet RPC or a config whose operator is not our key. */
  async init(): Promise<{ operator: string; mint: string; programId: string }> {
    if ((await this.conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("SOLANA_RPC_URL is not devnet");
    const cfg: any = await (this.program.account as any).config.fetch(this.configPda);
    if (!cfg.operator.equals(this.operator.publicKey)) {
      throw new Error(`OPERATOR_SECRET_KEY is not the config operator (${cfg.operator.toBase58()})`);
    }
    this.mint = cfg.usdcMint;
    return {
      operator: this.operator.publicKey.toBase58(),
      mint: this.mint.toBase58(),
      programId: this.program.programId.toBase58(),
    };
  }

  vaultAddress(phoneHash: Buffer): string {
    return this.vaultPda(phoneHash).toBase58();
  }

  async getVault(phoneHash: Buffer): Promise<VaultState | null> {
    const v: any = await this.read(() => (this.program.account as any).vault.fetchNullable(this.vaultPda(phoneHash)));
    if (!v) return null;
    return {
      frozen: v.frozen,
      dailyCap: BigInt(v.dailyCap.toString()),
      spentInWindow: BigInt(v.spentInWindow.toString()),
      windowStart: Number(v.windowStart.toString()),
      failedPinCount: v.failedPinCount,
      recipients: v.recipients.map((r: any) => ({
        wallet: r.wallet.toBase58(),
        activatesAt: Number(r.activatesAt.toString()),
      })),
    };
  }

  async getBalance(phoneHash: Buffer): Promise<bigint> {
    const ata = getAssociatedTokenAddressSync(this.mint, this.vaultPda(phoneHash), true);
    const info = await this.read(() => this.conn.getTokenAccountBalance(ata).catch(() => null));
    return info ? BigInt(info.value.amount) : 0n;
  }

  /**
   * The program's own clock (Clock sysvar unix_timestamp): what activates_at and the cap window use.
   * getBlockTime(latest slot) failed on some RPCs with "Block not available for slot" (M5, Helius).
   */
  async chainTime(): Promise<number> {
    return this.read(async () => {
      const info = await this.conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
      if (!info) throw new Error("Clock sysvar not available");
      return clockUnixTimestamp(info.data);
    });
  }

  getBlockHeight(): Promise<number> {
    return this.read(() => this.conn.getBlockHeight("confirmed"));
  }

  async buildTransfer(phoneHash: Buffer, recipient: string, amount: bigint, callId: Buffer): Promise<BuiltTx> {
    const vault = this.vaultPda(phoneHash);
    const to = new PublicKey(recipient);
    const toAta = getAssociatedTokenAddressSync(this.mint, to, true);
    const ix = await this.methods
      .transfer(new BN(amount.toString()), [...callId])
      .accountsStrict({
        operator: this.operator.publicKey,
        config: this.configPda,
        vault,
        usdcMint: this.mint,
        vaultAta: getAssociatedTokenAddressSync(this.mint, vault, true),
        recipient: to,
        recipientTokenAccount: toAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
    // The operator pays rent if the recipient has no token account yet.
    const ata = createAssociatedTokenAccountIdempotentInstruction(
      this.operator.publicKey,
      toAta,
      to,
      this.mint,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID
    );
    return this.read(() => this.sign([ata, ix]));
  }

  async sendRaw(raw: Uint8Array, skipPreflight: boolean): Promise<{ rejected: ProgramError | null }> {
    if (!skipPreflight) {
      const sim = await this.read(() =>
        this.conn.simulateTransaction(VersionedTransaction.deserialize(raw), {
          sigVerify: false,
          commitment: "confirmed",
        })
      );
      if (sim.value.err) {
        const p = programErrorFrom(sim.value.err);
        if (p) return { rejected: p };
        throw new ChainError(
          null,
          `simulation failed: ${JSON.stringify(sim.value.err)}`,
          isFeePayerProblem(sim.value.err)
        );
      }
    }
    try {
      await this.conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 5 });
    } catch (e) {
      // An RPC-level refusal means the node did not forward it. Anything else (timeout) is an unknown outcome.
      if (e instanceof SendTransactionError) throw new ChainError(null, e.message, isFeePayerProblem(e.message));
      throw e;
    }
    return { rejected: null };
  }

  async getSignatureStatus(signature: string): Promise<SigStatus> {
    const res = await this.read(() => this.conn.getSignatureStatuses([signature], { searchTransactionHistory: true }));
    const s = res.value[0];
    if (!s) return { state: "unknown" };
    if (s.err) return { state: "failed", error: programErrorFrom(s.err) };
    if (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") return { state: "confirmed" };
    return { state: "pending" };
  }

  async reportPin(phoneHash: Buffer, ok: boolean): Promise<string> {
    const ix = await this.methods
      .reportPin(ok)
      .accountsStrict({ operator: this.operator.publicKey, config: this.configPda, vault: this.vaultPda(phoneHash) })
      .instruction();
    return this.sendAndConfirm([ix]);
  }

  async freeze(phoneHash: Buffer): Promise<string> {
    const ix = await this.methods
      .freeze()
      .accountsStrict({ authority: this.operator.publicKey, config: this.configPda, vault: this.vaultPda(phoneHash) })
      .instruction();
    return this.sendAndConfirm([ix]);
  }

  async addRecipient(phoneHash: Buffer, wallet: string): Promise<string> {
    const ix = await this.methods
      .addRecipient(new PublicKey(wallet))
      .accountsStrict({ authority: this.operator.publicKey, config: this.configPda, vault: this.vaultPda(phoneHash) })
      .instruction();
    return this.sendAndConfirm([ix]);
  }

  async operatorSol(): Promise<number> {
    return (await this.read(() => this.conn.getBalance(this.operator.publicKey))) / LAMPORTS_PER_SOL;
  }

  // ---------- internals ----------

  // The IDL is loaded from JSON at runtime, so the method builders are untyped.
  private get methods(): any {
    return this.program.methods;
  }

  private vaultPda(phoneHash: Buffer): PublicKey {
    return PublicKey.findProgramAddressSync([Buffer.from("vault"), phoneHash], this.program.programId)[0];
  }

  private async sign(ixs: TransactionInstruction[]): Promise<BuiltTx> {
    const { blockhash, lastValidBlockHeight } = await this.conn.getLatestBlockhash("confirmed");
    const tx = new Transaction({ feePayer: this.operator.publicKey, blockhash, lastValidBlockHeight }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: CU_LIMIT }),
      ...ixs
    );
    tx.sign(this.operator);
    return { signature: utils.bytes.bs58.encode(tx.signature!), lastValidBlockHeight, raw: tx.serialize() };
  }

  /** For small operator actions: simulate (structured error), send, confirm. */
  private async sendAndConfirm(ixs: TransactionInstruction[]): Promise<string> {
    const built = await this.read(() => this.sign(ixs));
    const { rejected } = await this.sendRaw(built.raw, false);
    if (rejected) throw new ChainError(rejected, `program rejected: ${rejected.name}`);
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const st = await this.getSignatureStatus(built.signature);
      if (st.state === "confirmed") return built.signature;
      if (st.state === "failed") throw new ChainError(st.error, `tx failed: ${st.error?.name ?? "unknown"}`);
      if ((await this.getBlockHeight()) > built.lastValidBlockHeight) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new ChainError(null, `not confirmed: ${built.signature}`);
  }

  /** RPC reads: any failure becomes a ChainError so tools answer network_busy instead of 500. */
  private async read<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ChainError) throw e;
      throw new ChainError(null, `rpc error: ${(e as Error).message}`, isFeePayerProblem((e as Error).message));
    }
  }
}
