import { createTransferInstruction, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";
import {
  ata,
  DAY,
  DEFAULT_CAP,
  DELAY,
  Env,
  IDL,
  MAX_CAP,
  must,
  phoneHash,
  randomCallId,
  Sent,
  T0,
  U64_MAX,
} from "./harness";

const fails = (r: Sent, code: string) => {
  expect(r.ok, `expected failure ${code}, but tx succeeded`).to.equal(false);
  expect(r.err, r.logs.join("\n")).to.equal(code);
};

describe("1. config and vault", () => {
  it("creates config and vault (happy path)", async () => {
    const env = await new Env().setup();
    const c = env.fetchConfig();
    expect(c.admin.toBase58()).to.equal(env.admin.publicKey.toBase58());
    expect(c.operator.toBase58()).to.equal(env.operator.publicKey.toBase58());
    expect(c.usdcMint.toBase58()).to.equal(env.mint.publicKey.toBase58());
    expect(c.defaultDailyCap.toString()).to.equal(DEFAULT_CAP.toString());
    const v = env.fetchVault();
    expect(Buffer.from(v.phoneHash).equals(env.hash)).to.equal(true);
    expect(v.owner.toBase58()).to.equal(PublicKey.default.toBase58());
    expect(v.dailyCap.toString()).to.equal(DEFAULT_CAP.toString());
    expect(v.windowStart.toNumber()).to.equal(0);
    expect(v.frozen).to.equal(false);
    expect(v.recipients).to.have.length(0);
    expect(env.balance(env.vaultAta)).to.equal(0n);
  });

  it("rejects a duplicate init_vault", async () => {
    const env = await new Env().setup();
    const r = env.send([await env.initVaultIx()], [env.operator]);
    expect(r.ok).to.equal(false);
  });

  it("rejects a second initialize_config", async () => {
    const env = await new Env().setup();
    expect(env.send([await env.initConfigIx()], [env.payer]).ok).to.equal(false);
  });

  it("rejects invalid config: default cap above max", async () => {
    const env = new Env();
    env.createMint();
    fails(env.send([await env.initConfigIx({ defaultCap: 10n, maxCap: 9n })], [env.payer]), "InvalidConfig");
  });

  it("rejects invalid config: negative delay", async () => {
    const env = new Env();
    env.createMint();
    fails(env.send([await env.initConfigIx({ delay: -1 })], [env.payer]), "InvalidConfig");
  });

  it("only the operator can init a vault", async () => {
    const env = new Env();
    env.createMint();
    must(env.send([await env.initConfigIx()], [env.payer]));
    const r = env.send([await env.initVaultIx(env.admin.publicKey)], [env.admin]);
    fails(r, "Unauthorized");
  });
});

describe("2. transfer happy path", () => {
  it("moves balances exactly and emits Transferred with the call_id", async () => {
    const env = await new Env().setup({ fund: 50_000_000n });
    const r = await env.activeRecipient();
    const callId = randomCallId();
    const res = must(env.send([await env.transferIx(5_000_000n, r.publicKey, { callId })], [env.operator]));
    expect(env.balance(env.vaultAta)).to.equal(45_000_000n);
    expect(env.balance(ata(env.mint.publicKey, r.publicKey))).to.equal(5_000_000n);
    const ev = res.events.find((e) => e.name === "transferred");
    expect(ev, "Transferred event").to.not.equal(undefined);
    expect(Buffer.from(ev!.data.callId).equals(callId)).to.equal(true);
    expect(ev!.data.amount.toString()).to.equal("5000000");
    expect(ev!.data.vault.toBase58()).to.equal(env.vault.toBase58());
    expect(ev!.data.recipient.toBase58()).to.equal(r.publicKey.toBase58());
    expect(env.fetchVault().spentInWindow.toString()).to.equal("5000000");
  });
});

describe("3. cap (invariant 3)", () => {
  it("exactly the cap passes", async () => {
    const env = await new Env().setup({ fund: 100_000_000n });
    const r = await env.activeRecipient();
    must(env.send([await env.transferIx(DEFAULT_CAP, r.publicKey)], [env.operator]));
  });

  it("cap + 1 fails with CapExceeded", async () => {
    const env = await new Env().setup({ fund: 100_000_000n });
    const r = await env.activeRecipient();
    fails(env.send([await env.transferIx(DEFAULT_CAP + 1n, r.publicKey)], [env.operator]), "CapExceeded");
  });

  it("two transfers that together exceed the cap fail on the second", async () => {
    const env = await new Env().setup({ fund: 100_000_000n });
    const r = await env.activeRecipient();
    must(env.send([await env.transferIx(15_000_000n, r.publicKey)], [env.operator]));
    fails(env.send([await env.transferIx(5_000_001n, r.publicKey)], [env.operator]), "CapExceeded");
    expect(env.fetchVault().spentInWindow.toString()).to.equal("15000000");
  });
});

describe("4. window (invariant 3)", () => {
  it("does not reset at 86399 seconds, resets at 86400", async () => {
    const env = await new Env().setup({ fund: 100_000_000n });
    const r = await env.activeRecipient();
    must(env.send([await env.transferIx(DEFAULT_CAP, r.publicKey)], [env.operator]));
    const start = env.fetchVault().windowStart.toNumber();
    expect(BigInt(start)).to.equal(env.now());

    env.setTime(BigInt(start + DAY - 1));
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "CapExceeded");

    env.setTime(BigInt(start + DAY));
    must(env.send([await env.transferIx(DEFAULT_CAP, r.publicKey)], [env.operator]));
    const v = env.fetchVault();
    expect(v.windowStart.toNumber()).to.equal(start + DAY);
    expect(v.spentInWindow.toString()).to.equal(DEFAULT_CAP.toString());
  });
});

describe("5. recipient rules (invariant 2)", () => {
  it("unknown recipient fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const stranger = Keypair.generate();
    env.createAta(stranger.publicKey);
    fails(env.send([await env.transferIx(1n, stranger.publicKey)], [env.operator]), "RecipientNotFound");
  });

  it("pending recipient fails, passes after the delay", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = Keypair.generate();
    env.createAta(r.publicKey);
    must(env.send([await env.addRecipientIx(env.operator.publicKey, r.publicKey)], [env.operator]));
    expect(env.fetchVault().recipients[0].activatesAt.toString()).to.equal((T0 + BigInt(DELAY)).toString());
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "RecipientNotActive");
    env.warp(DELAY - 1);
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "RecipientNotActive");
    env.warp(1);
    must(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]));
  });

  it("duplicate add fails", async () => {
    const env = await new Env().setup();
    const w = Keypair.generate().publicKey;
    must(env.send([await env.addRecipientIx(env.operator.publicKey, w)], [env.operator]));
    fails(env.send([await env.addRecipientIx(env.operator.publicKey, w)], [env.operator]), "DuplicateRecipient");
  });

  it("the 9th recipient fails", async () => {
    const env = await new Env().setup();
    for (let i = 0; i < 8; i++) {
      must(env.send([await env.addRecipientIx(env.operator.publicKey, Keypair.generate().publicKey)], [env.operator]));
    }
    fails(
      env.send([await env.addRecipientIx(env.operator.publicKey, Keypair.generate().publicKey)], [env.operator]),
      "RecipientListFull"
    );
  });

  it("vault key as recipient fails", async () => {
    const env = await new Env().setup();
    fails(env.send([await env.addRecipientIx(env.operator.publicKey, env.vault)], [env.operator]), "InvalidRecipient");
  });

  it("remove_recipient removes and then transfer fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    must(env.send([await env.removeRecipientIx(env.operator.publicKey, r.publicKey)], [env.operator]));
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "RecipientNotFound");
    fails(
      env.send([await env.removeRecipientIx(env.operator.publicKey, r.publicKey)], [env.operator]),
      "RecipientNotFound"
    );
  });
});

describe("6. authorization", () => {
  it("non-operator cannot transfer, add a recipient, or report a PIN", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    const mallory = Keypair.generate();
    env.fund(mallory.publicKey);
    fails(env.send([await env.transferIx(1n, r.publicKey, { signer: mallory.publicKey })], [mallory]), "Unauthorized");
    fails(env.send([await env.addRecipientIx(mallory.publicKey, mallory.publicKey)], [mallory]), "Unauthorized");
    fails(env.send([await env.reportPinIx(false, mallory.publicKey)], [mallory]), "Unauthorized");
    fails(env.send([await env.freezeIx(mallory.publicKey)], [mallory]), "Unauthorized");
    fails(env.send([await env.removeRecipientIx(mallory.publicKey, r.publicKey)], [mallory]), "Unauthorized");
  });

  it("after update_config rotates the operator, the old operator fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    const newOp = Keypair.generate();
    env.fund(newOp.publicKey);
    must(env.send([await env.updateConfigIx(env.admin.publicKey, newOp.publicKey, null)], [env.admin]));
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "Unauthorized");
    must(env.send([await env.transferIx(1n, r.publicKey, { signer: newOp.publicKey })], [newOp]));
  });

  it("invariant 7: admin cannot move funds", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    fails(
      env.send([await env.transferIx(1n, r.publicKey, { signer: env.admin.publicKey })], [env.admin]),
      "Unauthorized"
    );
    // update_config takes no token accounts at all, so it has no path to the vault funds.
    const ix = IDL.instructions.find((i: any) => i.name === "update_config");
    expect(ix.accounts.map((a: any) => a.name)).to.deep.equal(["admin", "config"]);
  });

  it("invariant 1: operator cannot call update_config (cannot shorten delay or self-rotate)", async () => {
    const env = await new Env().setup();
    fails(env.send([await env.updateConfigIx(env.operator.publicKey, null, 0)], [env.operator]), "Unauthorized");
    fails(
      env.send([await env.updateConfigIx(env.operator.publicKey, Keypair.generate().publicKey, null)], [env.operator]),
      "Unauthorized"
    );
    expect(env.fetchConfig().newRecipientDelaySecs.toNumber()).to.equal(DELAY);
  });

  it("update_config rejects a negative delay", async () => {
    const env = await new Env().setup();
    fails(env.send([await env.updateConfigIx(env.admin.publicKey, null, -5)], [env.admin]), "InvalidConfig");
  });
});

describe("7. freeze (invariant 4)", () => {
  it("frozen blocks transfer and add_recipient but not remove_recipient", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    must(env.send([await env.freezeIx(env.operator.publicKey)], [env.operator]));
    fails(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]), "Frozen");
    fails(
      env.send([await env.addRecipientIx(env.operator.publicKey, Keypair.generate().publicKey)], [env.operator]),
      "Frozen"
    );
    must(env.send([await env.removeRecipientIx(env.operator.publicKey, r.publicKey)], [env.operator]));
  });

  it("three failed PIN reports freeze the vault", async () => {
    const env = await new Env().setup();
    const a = must(env.send([await env.reportPinIx(false)], [env.operator]));
    expect(a.events[0].name).to.equal("pinFailed");
    must(env.send([await env.reportPinIx(false)], [env.operator]));
    expect(env.fetchVault().frozen).to.equal(false);
    const c = must(env.send([await env.reportPinIx(false)], [env.operator]));
    expect(c.events[0].name).to.equal("vaultFrozen");
    const v = env.fetchVault();
    expect(v.frozen).to.equal(true);
    expect(v.failedPinCount).to.equal(3);
  });

  it("a successful PIN report resets the counter", async () => {
    const env = await new Env().setup();
    must(env.send([await env.reportPinIx(false)], [env.operator]));
    must(env.send([await env.reportPinIx(false)], [env.operator]));
    must(env.send([await env.reportPinIx(true)], [env.operator]));
    expect(env.fetchVault().failedPinCount).to.equal(0);
    must(env.send([await env.reportPinIx(false)], [env.operator]));
    must(env.send([await env.reportPinIx(false)], [env.operator]));
    expect(env.fetchVault().frozen).to.equal(false);
  });

  it("invariant 1: the operator cannot unfreeze", async () => {
    const env = await new Env().setup();
    must(env.send([await env.freezeIx(env.operator.publicKey)], [env.operator]));
    fails(env.send([await env.unfreezeIx(env.operator.publicKey)], [env.operator]), "Unauthorized");
    expect(env.fetchVault().frozen).to.equal(true);
  });

  it("the owner can unfreeze and the counter resets", async () => {
    const env = await new Env().setup();
    const owner = await env.linkOwner();
    for (let i = 0; i < 3; i++) must(env.send([await env.reportPinIx(false)], [env.operator]));
    must(env.send([await env.unfreezeIx(owner.publicKey)], [owner]));
    const v = env.fetchVault();
    expect(v.frozen).to.equal(false);
    expect(v.failedPinCount).to.equal(0);
  });

  it("the admin can unfreeze; unfreezing an unfrozen vault fails", async () => {
    const env = await new Env().setup();
    must(env.send([await env.freezeIx(env.operator.publicKey)], [env.operator]));
    must(env.send([await env.unfreezeIx(env.admin.publicKey)], [env.admin]));
    fails(env.send([await env.unfreezeIx(env.admin.publicKey)], [env.admin]), "NotFrozen");
  });

  it("a stranger cannot unfreeze", async () => {
    const env = await new Env().setup();
    must(env.send([await env.freezeIx(env.operator.publicKey)], [env.operator]));
    const m = Keypair.generate();
    env.fund(m.publicKey);
    fails(env.send([await env.unfreezeIx(m.publicKey)], [m]), "Unauthorized");
  });
});

describe("8. cap changes (invariant 1)", () => {
  it("operator can lower but not raise", async () => {
    const env = await new Env().setup();
    must(env.send([await env.setCapIx(env.operator.publicKey, 5_000_000n)], [env.operator]));
    expect(env.fetchVault().dailyCap.toString()).to.equal("5000000");
    fails(env.send([await env.setCapIx(env.operator.publicKey, 5_000_001n)], [env.operator]), "CannotRaiseCap");
  });

  it("owner can raise up to max_daily_cap and not above", async () => {
    const env = await new Env().setup();
    const owner = await env.linkOwner();
    must(env.send([await env.setCapIx(owner.publicKey, MAX_CAP)], [owner]));
    expect(env.fetchVault().dailyCap.toString()).to.equal(MAX_CAP.toString());
    fails(env.send([await env.setCapIx(owner.publicKey, MAX_CAP + 1n)], [owner]), "CapAboveCeiling");
  });

  it("a stranger cannot set the cap", async () => {
    const env = await new Env().setup();
    const m = Keypair.generate();
    env.fund(m.publicKey);
    fails(env.send([await env.setCapIx(m.publicKey, 1n)], [m]), "Unauthorized");
  });
});

describe("9. owner (invariant 1)", () => {
  const flipSigner = (ix: any, pk: PublicKey) => {
    ix.keys.find((k: any) => k.pubkey.equals(pk))!.isSigner = false;
    return ix;
  };

  it("link_owner requires operator, new owner and admin signatures", async () => {
    const env = await new Env().setup();
    const owner = Keypair.generate();
    env.fund(owner.publicKey);
    const op = env.operator,
      ad = env.admin;
    fails(
      env.send([flipSigner(await env.linkOwnerIx(owner.publicKey), owner.publicKey)], [op, ad]),
      "AccountNotSigner"
    );
    fails(
      env.send([flipSigner(await env.linkOwnerIx(owner.publicKey), op.publicKey)], [owner, ad]),
      "AccountNotSigner"
    );
    fails(
      env.send([flipSigner(await env.linkOwnerIx(owner.publicKey), ad.publicKey)], [op, owner]),
      "AccountNotSigner"
    );
    const m = Keypair.generate();
    env.fund(m.publicKey);
    fails(
      env.send([await env.linkOwnerIx(owner.publicKey, owner.publicKey, m.publicKey)], [m, owner, ad]),
      "Unauthorized"
    );
    must(env.send([await env.linkOwnerIx(owner.publicKey)], [op, owner, ad]));
    expect(env.fetchVault().owner.toBase58()).to.equal(owner.publicKey.toBase58());
  });

  it("a compromised operator cannot link a self-made owner key and then loosen limits", async () => {
    const env = await new Env().setup();
    const sock = Keypair.generate(); // a key the attacker controls, standing in as "owner"
    env.fund(sock.publicKey);
    // operator + its own sock puppet, with a substituted 'admin' the attacker also controls
    fails(
      env.send(
        [await env.linkOwnerIx(sock.publicKey, sock.publicKey, env.operator.publicKey, sock.publicKey)],
        [env.operator, sock]
      ),
      "Unauthorized"
    );
    expect(env.fetchVault().owner.toBase58()).to.equal(PublicKey.default.toBase58());
    fails(env.send([await env.setCapIx(sock.publicKey, MAX_CAP)], [sock]), "Unauthorized");
  });

  it("a second link fails (owner can never be changed)", async () => {
    const env = await new Env().setup();
    await env.linkOwner();
    const other = Keypair.generate();
    env.fund(other.publicKey);
    fails(env.send([await env.linkOwnerIx(other.publicKey)], [env.operator, other, env.admin]), "OwnerAlreadyLinked");
  });

  it("owner cannot be the operator or admin key", async () => {
    const env = await new Env().setup();
    fails(env.send([await env.linkOwnerIx(env.operator.publicKey)], [env.operator, env.admin]), "InvalidOwner");
    fails(env.send([await env.linkOwnerIx(env.admin.publicKey)], [env.operator, env.admin]), "InvalidOwner");
  });

  it("owner add_recipient is instant", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const owner = await env.linkOwner();
    const r = Keypair.generate();
    env.createAta(r.publicKey);
    must(env.send([await env.addRecipientIx(owner.publicKey, r.publicKey)], [owner]));
    expect(env.fetchVault().recipients[0].activatesAt.toString()).to.equal(env.now().toString());
    must(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]));
  });
});

describe("10. token safety (invariants 2, 3)", () => {
  it("wrong mint fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    const other = Keypair.generate();
    env.createMint(other);
    const otherAta = env.createAta(r.publicKey, other.publicKey);
    // recipient token account on another mint
    fails(
      env.send([await env.transferIx(1n, r.publicKey, { recipientTokenAccount: otherAta })], [env.operator]),
      "InvalidMint"
    );
    // the instruction's mint swapped for another mint (real vault ATA kept so the mint check is what fires)
    const ix = await env.transferIx(1n, r.publicKey, { mint: other.publicKey, recipientTokenAccount: otherAta });
    ix.keys.find((k) => k.pubkey.equals(ata(other.publicKey, env.vault)))!.pubkey = env.vaultAta;
    fails(env.send([ix], [env.operator]), "InvalidMint");
  });

  it("a recipient token account owned by someone else fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    const attacker = Keypair.generate();
    const attackerAta = env.createAta(attacker.publicKey);
    fails(
      env.send([await env.transferIx(1n, r.publicKey, { recipientTokenAccount: attackerAta })], [env.operator]),
      "InvalidTokenAccount"
    );
  });

  it("amount 0 fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    fails(env.send([await env.transferIx(0n, r.publicKey)], [env.operator]), "InvalidAmount");
  });

  it("amounts near u64::MAX fail with MathOverflow and never wrap", async () => {
    const env = new Env();
    await env.setup({ fund: 10n, defaultCap: 10n, maxCap: U64_MAX });
    const owner = await env.linkOwner();
    must(env.send([await env.setCapIx(owner.publicKey, U64_MAX)], [owner]));
    const r = await env.activeRecipient();
    must(env.send([await env.transferIx(1n, r.publicKey)], [env.operator]));
    fails(env.send([await env.transferIx(U64_MAX, r.publicKey)], [env.operator]), "MathOverflow");
    // 1 + (MAX-1) == MAX fits the cap exactly, so only the token balance stops it; the whole tx reverts.
    expect(env.send([await env.transferIx(U64_MAX - 1n, r.publicKey)], [env.operator]).ok).to.equal(false);
    expect(env.fetchVault().spentInWindow.toString()).to.equal("1");
  });

  it("a substituted vault ATA fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const r = await env.activeRecipient();
    const ix = await env.transferIx(1n, r.publicKey);
    const fake = env.createAta(env.operator.publicKey);
    env.mintTo(fake, 5n);
    ix.keys.find((k) => k.pubkey.equals(env.vaultAta))!.pubkey = fake;
    expect(env.send([ix], [env.operator]).ok).to.equal(false);
  });
});

describe("11. direct theft attempt (invariant 6)", () => {
  it("an SPL transfer out of the vault ATA signed by the operator fails", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    const dest = env.createAta(env.operator.publicKey);
    const r = env.send(
      [createTransferInstruction(env.vaultAta, dest, env.operator.publicKey, 1n, [], TOKEN_PROGRAM_ID)],
      [env.operator]
    );
    expect(r.ok).to.equal(false);
    expect(env.balance(env.vaultAta)).to.equal(10_000_000n);
  });

  it("vault ATA authority is the off-curve vault PDA", async () => {
    const env = await new Env().setup();
    expect(PublicKey.isOnCurve(env.vault.toBytes())).to.equal(false);
    const acc = { data: env.data(env.vaultAta)! };
    // SPL token account layout: owner at bytes 32..64
    expect(new PublicKey(acc.data.slice(32, 64)).toBase58()).to.equal(env.vault.toBase58());
  });
});

describe("invariant 5: no PIN or phone number on chain", () => {
  it("vault data holds only the HMAC, never the raw number, and no PIN field exists", async () => {
    const env = new Env();
    const phone = "+251911000001";
    env.hash = phoneHash(phone);
    await env.setup();
    const data = env.data(env.vault)!;
    expect(data.includes(Buffer.from(phone))).to.equal(false);
    expect(data.includes(Buffer.from(phone.slice(1)))).to.equal(false);
    expect(data.includes(env.hash)).to.equal(true);
    const fields = JSON.stringify(IDL.types).toLowerCase();
    expect(fields).to.not.match(/"name":"[a-z_]*(pin_hash|pin)"/);
    expect(fields).to.not.contain("phone_number");
    expect(fields).to.not.contain('"phone"');
  });
});

describe("12. compute units", () => {
  it("transfer uses under 100,000 CU (full 8-recipient list, last entry)", async () => {
    const env = await new Env().setup({ fund: 10_000_000n });
    for (let i = 0; i < 7; i++) {
      must(env.send([await env.addRecipientIx(env.operator.publicKey, Keypair.generate().publicKey)], [env.operator]));
    }
    const r = await env.activeRecipient();
    const res = must(env.send([await env.transferIx(1_000_000n, r.publicKey)], [env.operator]));
    console.log(`      transfer CU: ${res.cu}`);
    expect(Number(res.cu)).to.be.lessThan(100_000);
  });
});
