// Deploys the dialo program to DEVNET, initializes config, and runs one successful and one rejected
// transfer on a demo vault so both signatures can be recorded. Idempotent: re-running skips done steps.
// Usage: ts-node scripts/deploy-devnet.ts [--skip-deploy]
// Keys: deployer/admin = ANCHOR_WALLET or ~/.config/solana/id.json.
//       operator, demo owner, demo recipient live in ~/.config/dialo/ (never in the repo).
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import {
  clusterApiUrl,
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { execSync } from "child_process";
import { createHmac, randomBytes } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { LABEL, loadKeypair } from "./create-test-mint";

const ROOT = path.resolve(__dirname, "..");
const KEYDIR = path.join(os.homedir(), ".config/dialo");
const OUT = path.join(ROOT, "idl/devnet.json");
const MINT_FILE = path.join(ROOT, "idl/test-mint.devnet.json");
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

const DEFAULT_CAP = 20_000_000; // 20 test USDC
const MAX_CAP = 100_000_000; // 100 test USDC
const DELAY_SECS = 3_600;

function keypairAt(name: string): Keypair {
  mkdirSync(KEYDIR, { recursive: true });
  const p = path.join(KEYDIR, name);
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
  return loadKeypair(p);
}

async function topUp(conn: Connection, from: Keypair, to: PublicKey, sol: number) {
  if ((await conn.getBalance(to)) >= sol * LAMPORTS_PER_SOL * 0.5) return;
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports: sol * LAMPORTS_PER_SOL })
  );
  await sendAndConfirmTransaction(conn, tx, [from]);
}

async function main() {
  const conn = new Connection(process.env.RPC_URL ?? clusterApiUrl("devnet"), "confirmed");
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("refusing to run: RPC is not devnet");

  if (!process.argv.includes("--skip-deploy")) {
    execSync("anchor deploy --provider.cluster devnet", { cwd: ROOT, stdio: "inherit" });
  }

  const deployer = loadKeypair();
  const operator = keypairAt("operator-devnet.json");
  const demoOwner = keypairAt("demo-owner-devnet.json");
  const demoRecipient = keypairAt("demo-recipient-devnet.json");
  await topUp(conn, deployer, operator.publicKey, 0.5);
  await topUp(conn, deployer, demoOwner.publicKey, 0.05);

  const idl = JSON.parse(readFileSync(path.join(ROOT, "target/idl/dialo.json"), "utf8"));
  const provider = new AnchorProvider(conn, new Wallet(deployer), { commitment: "confirmed" });
  const program = new Program(idl, provider);
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program.programId);

  if (!existsSync(MINT_FILE)) throw new Error("run scripts/create-test-mint.ts first");
  const mint = new PublicKey(JSON.parse(readFileSync(MINT_FILE, "utf8")).mint);

  // Config is created right after deploy; whoever inits first becomes admin (see M1-REPORT self-review).
  if (!(await conn.getAccountInfo(config))) {
    const sig = await program.methods
      .initializeConfig(
        deployer.publicKey,
        operator.publicKey,
        mint,
        new BN(DEFAULT_CAP),
        new BN(MAX_CAP),
        new BN(DELAY_SECS)
      )
      .accountsStrict({ payer: deployer.publicKey, config, systemProgram: SystemProgram.programId })
      .rpc();
    console.log("initialize_config:", sig);
  }
  // initialize_config is ungated, so a front-runner could own config; refuse to continue if it isn't ours.
  const cfg: any = await (program.account as any).config.fetch(config);
  if (!cfg.admin.equals(deployer.publicKey) || !cfg.usdcMint.equals(mint)) {
    throw new Error(`config ${config.toBase58()} is not ours (admin ${cfg.admin.toBase58()}); aborting`);
  }
  if (!cfg.operator.equals(operator.publicKey)) {
    throw new Error(`config operator ${cfg.operator.toBase58()} != local operator key; rotate with update_config`);
  }

  // Demo vault keyed by an HMAC of a fake demo number.
  const hash = createHmac("sha256", process.env.PHONE_HMAC_SECRET ?? "devnet-demo-secret")
    .update("+10000000000")
    .digest();
  const [vault] = PublicKey.findProgramAddressSync([Buffer.from("vault"), hash], program.programId);
  const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
  const opProgram = new Program(idl, new AnchorProvider(conn, new Wallet(operator), { commitment: "confirmed" }));

  if (!(await conn.getAccountInfo(vault))) {
    const sig = await opProgram.methods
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
    console.log("init_vault:", sig);
    await mintTo(conn, deployer, mint, vaultAta, deployer, 100_000_000);
    console.log(`funded demo vault with 100 ${LABEL}`);
  }

  const v: any = await (opProgram.account as any).vault.fetch(vault);
  if (v.owner.equals(PublicKey.default)) {
    const sig = await opProgram.methods
      .linkOwner(demoOwner.publicKey)
      .accountsStrict({
        operator: operator.publicKey,
        newOwner: demoOwner.publicKey,
        admin: deployer.publicKey,
        config,
        vault,
      })
      .signers([demoOwner, deployer])
      .rpc();
    console.log("link_owner:", sig);
  }

  const recipientAta = (await getOrCreateAssociatedTokenAccount(conn, deployer, mint, demoRecipient.publicKey)).address;
  const fresh: any = await (opProgram.account as any).vault.fetch(vault);
  if (!fresh.recipients.some((r: any) => r.wallet.equals(demoRecipient.publicKey))) {
    const ownerProgram = new Program(idl, new AnchorProvider(conn, new Wallet(demoOwner), { commitment: "confirmed" }));
    const sig = await ownerProgram.methods
      .addRecipient(demoRecipient.publicKey)
      .accountsStrict({ authority: demoOwner.publicKey, config, vault })
      .rpc();
    console.log("add_recipient (owner, instant):", sig);
  }

  const transferIx = (amount: number) =>
    opProgram.methods
      .transfer(new BN(amount), [...randomBytes(16)])
      .accountsStrict({
        operator: operator.publicKey,
        config,
        vault,
        usdcMint: mint,
        vaultAta,
        recipient: demoRecipient.publicKey,
        recipientTokenAccount: recipientAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .instruction();

  const ok = await sendAndConfirmTransaction(conn, new Transaction().add(await transferIx(5_000_000)), [operator]);
  console.log("transfer 5 test USDC (expected success):", ok);

  // Over-cap transfer sent with skipPreflight so the rejection lands on chain with a signature.
  const badTx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    await transferIx(50_000_000)
  );
  badTx.feePayer = operator.publicKey;
  badTx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  badTx.sign(operator);
  const rejected = await conn.sendRawTransaction(badTx.serialize(), { skipPreflight: true });
  const res = await conn.confirmTransaction(rejected, "confirmed");
  const logs =
    (await conn.getTransaction(rejected, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }))?.meta
      ?.logMessages ?? [];
  const code = logs.join("\n").match(/Error Code: (\w+)/)?.[1];
  console.log(`transfer 50 test USDC (expected CapExceeded): ${rejected} -> ${code ?? JSON.stringify(res.value.err)}`);
  if (!res.value.err || code !== "CapExceeded") throw new Error("over-cap transfer was not rejected with CapExceeded");

  const out = {
    cluster: "devnet",
    programId: program.programId.toBase58(),
    config: config.toBase58(),
    admin: deployer.publicKey.toBase58(),
    operator: operator.publicKey.toBase58(),
    mint: mint.toBase58(),
    mintLabel: LABEL,
    demoVault: vault.toBase58(),
    demoVaultAta: vaultAta.toBase58(),
    demoRecipient: demoRecipient.publicKey.toBase58(),
    successfulTransfer: ok,
    rejectedTransfer: rejected,
  };
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
