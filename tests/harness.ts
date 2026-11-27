// Test harness: LiteSVM runs the compiled program in-process and lets us set the clock exactly.
import { BN, EventParser, Program } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  MINT_SIZE,
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
  AccountLayout,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { createHmac, randomBytes } from "crypto";
import { readFileSync } from "fs";
import { FailedTransactionMetadata, LiteSVM, TransactionMetadata } from "litesvm";
import path from "path";
import type { Address, Transaction as KitTransaction } from "@solana/kit";
import type { Dialo } from "../target/types/dialo";

const ROOT = path.resolve(__dirname, "..");
export const IDL = JSON.parse(readFileSync(path.join(ROOT, "target/idl/dialo.json"), "utf8"));
export const PROGRAM_ID = new PublicKey(IDL.address);
export const T0 = 1_764_000_000n; // a realistic unix time so window math is exercised
export const DAY = 86_400;
export const DELAY = 3_600;
export const DEFAULT_CAP = 20_000_000n; // 20 test USDC (6 decimals)
export const MAX_CAP = 100_000_000n;
export const U64_MAX = (1n << 64n) - 1n;

// Coder-only Program: we never let it touch a network; LiteSVM sends everything.
export const program = new Program<Dialo>(IDL, { connection: new Connection("http://127.0.0.1:1") } as any);
const parser = new EventParser(PROGRAM_ID, program.coder);

export type Sent = { ok: boolean; logs: string[]; cu: bigint; err?: string; events: { name: string; data: any }[] };

export function phoneHash(e164: string, secret = "test-server-secret"): Buffer {
  return createHmac("sha256", secret).update(e164).digest();
}

export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID)[0];
export const vaultPda = (hash: Buffer) => PublicKey.findProgramAddressSync([Buffer.from("vault"), hash], PROGRAM_ID)[0];
export const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

export class Env {
  svm = new LiteSVM();
  payer = Keypair.generate();
  admin = Keypair.generate();
  operator = Keypair.generate();
  mintAuthority = Keypair.generate();
  mint = Keypair.generate();
  hash = phoneHash("+251911000001");
  vault = vaultPda(this.hash);
  vaultAta!: PublicKey;

  constructor() {
    this.svm.addProgramFromFile(addr(PROGRAM_ID), path.join(ROOT, "target/deploy/dialo.so"));
    for (const k of [this.payer, this.admin, this.operator, this.mintAuthority]) this.fund(k.publicKey);
    this.setTime(T0);
    this.vaultAta = ata(this.mint.publicKey, this.vault);
  }

  fund(pk: PublicKey) {
    this.svm.airdrop(addr(pk), BigInt(100 * LAMPORTS_PER_SOL) as any);
  }

  now(): bigint {
    return this.svm.getClock().unixTimestamp;
  }

  setTime(t: bigint) {
    const c = this.svm.getClock();
    c.unixTimestamp = t;
    this.svm.setClock(c);
  }

  warp(secs: number) {
    this.setTime(this.now() + BigInt(secs));
  }

  send(ixs: TransactionInstruction[], signers: Keypair[], feePayer = signers[0]): Sent {
    this.svm.expireBlockhash();
    const tx = new Transaction();
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.feePayer = feePayer.publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    const res = this.svm.sendTransaction(toKit(tx));
    if (res instanceof FailedTransactionMetadata) {
      const logs = res.meta().logs();
      const code = logs.join("\n").match(/Error Code: (\w+)/)?.[1];
      return { ok: false, logs, cu: res.meta().computeUnitsConsumed(), err: code ?? String(res.err()), events: [] };
    }
    const meta = res as TransactionMetadata;
    const logs = meta.logs();
    return { ok: true, logs, cu: meta.computeUnitsConsumed(), events: [...parser.parseLogs(logs)] };
  }

  data(pk: PublicKey): Buffer | null {
    const acc = this.svm.getAccount(addr(pk));
    return acc.exists ? Buffer.from(acc.data) : null;
  }

  // ---- token helpers ----
  createMint(mint = this.mint, decimals = 6) {
    const rent = this.svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE));
    const r = this.send(
      [
        SystemProgram.createAccount({
          fromPubkey: this.payer.publicKey,
          newAccountPubkey: mint.publicKey,
          lamports: Number(rent),
          space: MINT_SIZE,
          programId: TOKEN_PROGRAM_ID,
        }),
        createInitializeMint2Instruction(mint.publicKey, decimals, this.mintAuthority.publicKey, null),
      ],
      [this.payer, mint]
    );
    if (!r.ok) throw new Error("createMint failed: " + r.logs.join("\n"));
  }

  createAta(owner: PublicKey, mint = this.mint.publicKey): PublicKey {
    const a = ata(mint, owner);
    const r = this.send(
      [createAssociatedTokenAccountIdempotentInstruction(this.payer.publicKey, a, owner, mint)],
      [this.payer]
    );
    if (!r.ok) throw new Error("createAta failed: " + r.logs.join("\n"));
    return a;
  }

  mintTo(dest: PublicKey, amount: bigint, mint = this.mint.publicKey) {
    const r = this.send(
      [createMintToInstruction(mint, dest, this.mintAuthority.publicKey, amount)],
      [this.payer, this.mintAuthority]
    );
    if (!r.ok) throw new Error("mintTo failed: " + r.logs.join("\n"));
  }

  balance(tokenAccount: PublicKey): bigint {
    const d = this.data(tokenAccount);
    if (!d) throw new Error("no token account " + tokenAccount.toBase58());
    return AccountLayout.decode(d).amount;
  }

  // ---- program state ----
  fetchVault(v = this.vault) {
    const d = this.data(v);
    if (!d) throw new Error("vault missing");
    return program.coder.accounts.decode("vault", d);
  }

  fetchConfig() {
    const d = this.data(configPda());
    if (!d) throw new Error("config missing");
    return program.coder.accounts.decode("config", d);
  }

  // ---- instruction builders ----
  async initConfigIx(
    opts: Partial<{ defaultCap: bigint; maxCap: bigint; delay: number; operator: PublicKey; mint: PublicKey }> = {}
  ) {
    return program.methods
      .initializeConfig(
        this.admin.publicKey,
        opts.operator ?? this.operator.publicKey,
        opts.mint ?? this.mint.publicKey,
        new BN((opts.defaultCap ?? DEFAULT_CAP).toString()),
        new BN((opts.maxCap ?? MAX_CAP).toString()),
        new BN(opts.delay ?? DELAY)
      )
      .accountsStrict({ payer: this.payer.publicKey, config: configPda(), systemProgram: SystemProgram.programId })
      .instruction();
  }

  async initVaultIx(signer: PublicKey = this.operator.publicKey, hash = this.hash) {
    const vault = vaultPda(hash);
    return program.methods
      .initVault([...hash])
      .accountsStrict({
        operator: signer,
        config: configPda(),
        vault,
        usdcMint: this.mint.publicKey,
        vaultAta: ata(this.mint.publicKey, vault),
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
  }

  async addRecipientIx(signer: PublicKey, wallet: PublicKey) {
    return program.methods
      .addRecipient(wallet)
      .accountsStrict({ authority: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async removeRecipientIx(signer: PublicKey, wallet: PublicKey) {
    return program.methods
      .removeRecipient(wallet)
      .accountsStrict({ authority: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async transferIx(
    amount: bigint,
    recipient: PublicKey,
    opts: Partial<{ signer: PublicKey; recipientTokenAccount: PublicKey; callId: Buffer; mint: PublicKey }> = {}
  ) {
    const mint = opts.mint ?? this.mint.publicKey;
    return program.methods
      .transfer(new BN(amount.toString()), [...(opts.callId ?? Buffer.alloc(16, 7))])
      .accountsStrict({
        operator: opts.signer ?? this.operator.publicKey,
        config: configPda(),
        vault: this.vault,
        usdcMint: mint,
        vaultAta: ata(mint, this.vault),
        recipient,
        recipientTokenAccount: opts.recipientTokenAccount ?? ata(this.mint.publicKey, recipient),
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();
  }

  async reportPinIx(ok: boolean, signer = this.operator.publicKey) {
    return program.methods
      .reportPin(ok)
      .accountsStrict({ operator: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async freezeIx(signer: PublicKey) {
    return program.methods
      .freeze()
      .accountsStrict({ authority: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async unfreezeIx(signer: PublicKey) {
    return program.methods
      .unfreeze()
      .accountsStrict({ authority: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async setCapIx(signer: PublicKey, cap: bigint) {
    return program.methods
      .setCap(new BN(cap.toString()))
      .accountsStrict({ authority: signer, config: configPda(), vault: this.vault })
      .instruction();
  }

  async linkOwnerIx(
    owner: PublicKey,
    newOwnerSigner: PublicKey = owner,
    operator = this.operator.publicKey,
    admin = this.admin.publicKey
  ) {
    return program.methods
      .linkOwner(owner)
      .accountsStrict({ operator, newOwner: newOwnerSigner, admin, config: configPda(), vault: this.vault })
      .instruction();
  }

  async updateConfigIx(signer: PublicKey, newOperator: PublicKey | null, newDelay: number | null) {
    return program.methods
      .updateConfig(newOperator, newDelay === null ? null : new BN(newDelay))
      .accountsStrict({ admin: signer, config: configPda() })
      .instruction();
  }

  // ---- composite setup ----
  /** Mint, config, vault, vault funded with `fund` test USDC base units. */
  async setup(opts: { fund?: bigint; defaultCap?: bigint; maxCap?: bigint; delay?: number } = {}) {
    this.createMint();
    must(this.send([await this.initConfigIx(opts)], [this.payer]));
    must(this.send([await this.initVaultIx()], [this.operator]));
    if ((opts.fund ?? 0n) > 0n) this.mintTo(this.vaultAta, opts.fund!);
    return this;
  }

  /** A wallet with an ATA that the operator added and that is already past the delay. */
  async activeRecipient(): Promise<Keypair> {
    const r = Keypair.generate();
    this.createAta(r.publicKey);
    must(this.send([await this.addRecipientIx(this.operator.publicKey, r.publicKey)], [this.operator]));
    this.warp(DELAY);
    return r;
  }

  async linkOwner(): Promise<Keypair> {
    const owner = Keypair.generate();
    this.fund(owner.publicKey);
    must(this.send([await this.linkOwnerIx(owner.publicKey)], [this.operator, owner, this.admin]));
    return owner;
  }
}

// litesvm 1.x takes @solana/kit types; Anchor's client builds web3.js v1 transactions, so convert the wire form.
const addr = (pk: PublicKey) => pk.toBase58() as Address;
function toKit(tx: Transaction): KitTransaction {
  return {
    messageBytes: tx.serializeMessage(),
    signatures: Object.fromEntries(tx.signatures.map((s) => [s.publicKey.toBase58(), s.signature])),
  } as unknown as KitTransaction;
}

export function must(r: Sent): Sent {
  if (!r.ok) throw new Error(`expected success, got ${r.err}\n${r.logs.join("\n")}`);
  return r;
}

export const randomCallId = () => randomBytes(16);
