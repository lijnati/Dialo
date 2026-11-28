// Enrolls a phone number: creates the DB user (scrypt PIN hash), runs init_vault on DEVNET, seeds contacts.
// There is no signup endpoint; this script is the only way in.
//
// Usage (from server/): ENROLL_PIN=1234 pnpm enroll --phone +251911234567 \
//          --contact "Abebe=<wallet>" [--pending-contact "Chaltu=<wallet>"] [--fund 100]
//   --contact          added to the vault on chain by the linked owner key, so it is active at once
//   --pending-contact  stored in the DB only; the voice add_recipient tool puts it on chain (pending for the delay)
//   --fund             mints test USDC (self-made devnet mint, not real USDC) to the vault up to this balance
// The PIN comes from ENROLL_PIN, never argv, so it stays out of shell history and process lists.
//
// Keys: operator from OPERATOR_SECRET_KEY (server/.env). ADMIN_KEYPAIR_PATH is read only by enrollment scripts
// (never by the server): the admin co-signs link_owner and is the test mint's authority. Owner keys are generated
// per vault under ~/.config/dialo/owners/ and never stored in the repo.
import { AnchorProvider, Program, Wallet } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAccount,
  getAssociatedTokenAddressSync,
  mintTo,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { normalizeNickname } from "../server/src/contacts";
import { loadEnv } from "../server/src/env";
import { hashPin } from "../server/src/pin";
import { normalizePhone, phoneHash } from "../server/src/phone";
import { SupabaseStore } from "../server/src/supabase-store";
import { LABEL } from "./create-test-mint";

const ROOT = path.resolve(__dirname, "..");
const IDL = JSON.parse(readFileSync(path.join(ROOT, "idl/dialo.json"), "utf8"));
const OWNER_DIR = path.join(os.homedir(), ".config/dialo/owners");
const DECIMALS = 6;

export interface EnrollContact {
  name: string;
  wallet: string;
  active: boolean;
}

export interface EnrollOptions {
  phone: string;
  pin: string;
  contacts: EnrollContact[];
  fund?: number; // whole test USDC
  log?: (line: string) => void;
}

export interface EnrollResult {
  userId: string;
  phoneHash: Buffer;
  vault: string;
  vaultAta: string;
  owner: string | null;
  signatures: { label: string; signature: string }[];
}

export function loadServerEnv() {
  const envFile = path.join(ROOT, "server/.env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return loadEnv();
}

function keypairFile(p: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
}

function ownerKeypair(hash: Buffer, create: boolean): Keypair | null {
  const p = path.join(OWNER_DIR, `${hash.toString("hex").slice(0, 16)}.json`);
  if (existsSync(p)) return keypairFile(p);
  if (!create) return null;
  mkdirSync(OWNER_DIR, { recursive: true });
  const kp = Keypair.generate();
  writeFileSync(p, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

export async function enroll(o: EnrollOptions): Promise<EnrollResult> {
  const log = o.log ?? ((l: string) => process.stdout.write(l + "\n"));
  const env = loadServerEnv();
  const e164 = normalizePhone(o.phone);
  if (!e164) throw new Error("phone is not a valid international number (use +<country><number>)");
  const hash = phoneHash(env.phoneHmacKey, e164);
  const sigs: EnrollResult["signatures"] = [];

  const conn = new Connection(env.rpcUrl, "confirmed");
  const operator = Keypair.fromSecretKey(env.operatorSecretKey);
  const program = new Program(IDL, new AnchorProvider(conn, new Wallet(operator), { commitment: "confirmed" }));
  const m: any = program.methods;
  const acct: any = program.account;
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from("vault"), hash], program.programId);
  const cfg = await acct.config.fetch(config);
  if (!cfg.operator.equals(operator.publicKey)) throw new Error("OPERATOR_SECRET_KEY is not the config operator");
  const mint: PublicKey = cfg.usdcMint;
  const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
  const admin = process.env.ADMIN_KEYPAIR_PATH ? keypairFile(process.env.ADMIN_KEYPAIR_PATH) : null;
  if (admin && !cfg.admin.equals(admin.publicKey)) throw new Error("ADMIN_KEYPAIR_PATH is not the config admin");

  // 1. Vault on chain (operator pays).
  if (!(await conn.getAccountInfo(vault))) {
    const s = await m
      .initVault([...hash])
      .accountsStrict({
        operator: operator.publicKey,
        config,
        vault,
        usdcMint: mint,
        vaultAta,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    sigs.push({ label: "init_vault", signature: s });
    log(`init_vault ${vault.toBase58()}`);
  }

  // 2. Owner key (admin co-signs link_owner), so active contacts can be added without the operator's delay.
  const active = o.contacts.filter((c) => c.active);
  let v = await acct.vault.fetch(vault);
  let owner: Keypair | null = null;
  if (active.length > 0) {
    if (v.owner.equals(PublicKey.default)) {
      if (!admin) throw new Error("--contact needs ADMIN_KEYPAIR_PATH to link an owner (or use --pending-contact)");
      owner = ownerKeypair(hash, true)!;
      const s = await m
        .linkOwner(owner.publicKey)
        .accountsStrict({
          operator: operator.publicKey,
          newOwner: owner.publicKey,
          admin: admin.publicKey,
          config,
          vault,
        })
        .signers([owner, admin])
        .rpc();
      sigs.push({ label: "link_owner", signature: s });
      log(`link_owner ${owner.publicKey.toBase58()}`);
    } else {
      owner = ownerKeypair(hash, false);
      if (!owner || !v.owner.equals(owner.publicKey))
        throw new Error("vault has an owner whose key is not on this machine");
    }
    v = await acct.vault.fetch(vault);
    for (const c of active) {
      const wallet = new PublicKey(c.wallet);
      if (v.recipients.some((r: any) => r.wallet.equals(wallet))) continue;
      // Operator pays the fee; the owner signs, which makes the recipient active immediately.
      const s = await m
        .addRecipient(wallet)
        .accountsStrict({ authority: owner.publicKey, config, vault })
        .signers([owner])
        .rpc();
      sigs.push({ label: `add_recipient(owner) ${c.name}`, signature: s });
      log(`add_recipient (owner, active now) ${c.name}`);
    }
  }

  // 3. Fund with test USDC up to the target balance (admin is the mint authority).
  if (o.fund) {
    const target = BigInt(o.fund) * 10n ** BigInt(DECIMALS);
    const have = (await getAccount(conn, vaultAta)).amount;
    if (have < target) {
      if (!admin) throw new Error("--fund needs ADMIN_KEYPAIR_PATH (the test mint authority)");
      const s = await mintTo(conn, admin, mint, vaultAta, admin, target - have);
      sigs.push({ label: "mint test USDC", signature: s });
      log(`funded vault to ${o.fund} ${LABEL}`);
    }
  }

  // 4. DB rows. Only the HMAC of the number and a salted, peppered scrypt hash of the PIN are stored.
  const store = new SupabaseStore(env.supabaseUrl, env.supabaseServiceRoleKey);
  const pin = await hashPin(o.pin, env.pinPepper);
  const user = await store.sb
    .from("users")
    .upsert(
      { phone_hash: hash.toString("hex"), pin_hash: pin.hash, pin_salt: pin.salt, pin_attempts: 0, locked_at: null },
      { onConflict: "phone_hash" }
    )
    .select("id")
    .single();
  if (user.error) throw new Error(`db: ${user.error.message}`);
  const rows = o.contacts.map((c) => {
    const norm = normalizeNickname(c.name);
    if (!norm) throw new Error(`bad nickname: ${c.name}`);
    new PublicKey(c.wallet); // throws on a malformed address
    return { user_id: user.data.id, nickname_norm: norm, nickname_display: c.name.trim(), wallet: c.wallet };
  });
  if (rows.length) {
    const r = await store.sb.from("contacts").upsert(rows, { onConflict: "user_id,nickname_norm" });
    if (r.error) throw new Error(`db: ${r.error.message}`);
  }
  log(`user ${user.data.id} enrolled with ${rows.length} contact(s)`);

  return {
    userId: user.data.id,
    phoneHash: hash,
    vault: vault.toBase58(),
    vaultAta: vaultAta.toBase58(),
    owner: owner?.publicKey.toBase58() ?? null,
    signatures: sigs,
  };
}

function args(flag: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => a === flag && process.argv[i + 1] && out.push(process.argv[i + 1]!));
  return out;
}

const parseContacts = (flag: string, active: boolean): EnrollContact[] =>
  args(flag).map((s) => {
    const i = s.lastIndexOf("=");
    if (i < 1) throw new Error(`${flag} expects Name=<wallet>`);
    return { name: s.slice(0, i), wallet: s.slice(i + 1), active };
  });

if (require.main === module) {
  (async () => {
    const phone = args("--phone")[0];
    const pin = process.env.ENROLL_PIN;
    if (!phone || !pin)
      throw new Error("usage: ENROLL_PIN=<4-6 digits> pnpm enroll --phone <+E.164> --contact Name=<wallet>");
    const r = await enroll({
      phone,
      pin,
      contacts: [...parseContacts("--contact", true), ...parseContacts("--pending-contact", false)],
      fund: args("--fund")[0] ? Number(args("--fund")[0]) : undefined,
    });
    for (const s of r.signatures)
      console.log(`${s.label}: https://explorer.solana.com/tx/${s.signature}?cluster=devnet`);
    console.log(`vault ${r.vault}`);
    process.exit(0); // the confirmation websocket keeps the process alive otherwise
  })().catch((e) => {
    console.error((e as Error).message);
    process.exit(1);
  });
}
