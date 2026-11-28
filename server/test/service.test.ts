import { afterAll, describe, expect, it } from "vitest";
import { assertNoSecretsLogged, HASH, PIN, setup } from "./fakes";

// Wrong PINs used below must not show up in logs either.
afterAll(() => assertNoSecretsLogged(["0000", "1111", "2222", "9999"]));

async function prepare(s: Awaited<ReturnType<typeof setup>>, name = "Abebe", amount = "5") {
  const r = await s.service.prepareSend(HASH, name, amount);
  expect(r.ok).toBe(true);
  return r.data!.intent_id as string;
}

describe("get_balance", () => {
  it("returns a decimal string from base units", async () => {
    const s = await setup();
    s.chain.balance = 12_345_678n;
    const r = await s.service.getBalance(HASH);
    expect(r).toMatchObject({ ok: true, code: "balance", data: { balance: "12.345678" } });
    expect(r.say).toContain("12.345678 test USDC");
  });
});

describe("prepare_send", () => {
  it("stores a pending intent and says the exact amount and display name", async () => {
    const s = await setup();
    const r = await s.service.prepareSend(HASH, "abebe", "5.5");
    expect(r.code).toBe("confirm_required");
    expect(r.say).toContain("5.5 test USDC");
    expect(r.say).toContain("Abebe");
    const i = s.store.intents.get(r.data!.intent_id as string)!;
    expect(i).toMatchObject({
      status: "pending",
      amount_base_units: 5_500_000n,
      recipient_wallet: s.chain.vault.recipients[0]!.wallet,
    });
    expect(s.chain.sends).toHaveLength(0);
  });

  it("does not enforce the cap off chain", async () => {
    const s = await setup();
    const r = await s.service.prepareSend(HASH, "Abebe", "50"); // cap is 20
    expect(r.code).toBe("confirm_required");
  });

  it("rejects bad amounts and contacts before anything is stored", async () => {
    const s = await setup();
    for (const a of ["-5", "0", "1e3", "5000001"]) {
      expect((await s.service.prepareSend(HASH, "Abebe", a)).code).toBe("invalid_amount");
    }
    expect((await s.service.prepareSend(HASH, "Kebede", "5")).code).toBe("recipient_unknown");
    const amb = await s.service.prepareSend(HASH, "sara", "5");
    expect(amb.code).toBe("ambiguous_contact");
    expect(amb.data!.options).toEqual(["Sara Bekele", "Sara Tesfaye"]);
    expect(s.store.intents.size).toBe(0);
  });
});

describe("confirm_send: PIN", () => {
  it("wrong PIN counts attempts, third locks and freezes, locked user is stopped before any send", async () => {
    const s = await setup();
    const id = await prepare(s);
    const r1 = await s.service.confirmSend(HASH, id, "0000");
    expect(r1).toMatchObject({ code: "wrong_pin", data: { attempts_left: 2 } });
    const r2 = await s.service.confirmSend(HASH, id, "1111");
    expect(r2).toMatchObject({ code: "wrong_pin", data: { attempts_left: 1 } });
    const r3 = await s.service.confirmSend(HASH, id, "2222");
    expect(r3.code).toBe("locked");
    await s.service.queue.idle();
    expect(s.chain.calls).toEqual(["report_pin(false)", "report_pin(false)", "report_pin(false)", "freeze"]);
    expect(s.chain.vault.frozen).toBe(true);

    // Even the correct PIN is refused now, with no chain traffic.
    const r4 = await s.service.confirmSend(HASH, id, PIN);
    expect(r4.code).toBe("locked");
    expect((await s.service.prepareSend(HASH, "Abebe", "5")).code).toBe("locked");
    await s.service.queue.idle();
    expect(s.chain.calls).toHaveLength(4);
    expect(s.chain.sends).toHaveLength(0);
  });

  it("correct PIN after failures resets the counter and reports success once", async () => {
    const s = await setup();
    const id = await prepare(s);
    await s.service.confirmSend(HASH, id, "0000");
    const r = await s.service.confirmSend(HASH, id, PIN);
    expect(r.code).toBe("sent");
    await s.service.queue.idle();
    expect(s.chain.calls).toEqual(["report_pin(false)", "report_pin(true)"]);
    expect(s.store.users[0]!.pin_attempts).toBe(0);

    // A clean success does not touch report_pin.
    await s.service.confirmSend(HASH, await prepare(s), PIN);
    await s.service.queue.idle();
    expect(s.chain.calls).toHaveLength(2);
  });

  it("concurrent wrong PINs are serialized and each counted", async () => {
    const s = await setup();
    const id = await prepare(s);
    const rs = await Promise.all([1, 2, 3].map(() => s.service.confirmSend(HASH, id, "9999")));
    expect(rs.map((r) => r.code).sort()).toEqual(["locked", "wrong_pin", "wrong_pin"]);
    expect(s.store.users[0]!.pin_attempts).toBe(3);
  });
});

describe("confirm_send: single use", () => {
  it("two concurrent confirms send exactly once and both report the same result", async () => {
    const s = await setup();
    s.chain.sendDelayMs = 20;
    const id = await prepare(s);
    const [a, b] = await Promise.all([s.service.confirmSend(HASH, id, PIN), s.service.confirmSend(HASH, id, PIN)]);
    expect(s.chain.sends).toHaveLength(1);
    expect(s.chain.landed).toHaveLength(1);
    expect(a.code).toBe("sent");
    expect(b.code).toBe("sent");
    expect(a.data!.signature).toBe(b.data!.signature);

    // A later confirm needs no PIN (a wrong one is not even counted) and sends nothing.
    const c = await s.service.confirmSend(HASH, id, "0000");
    expect(c).toMatchObject({ code: "sent", data: { signature: a.data!.signature } });
    expect(s.store.users[0]!.pin_attempts).toBe(0);
    expect(s.chain.sends).toHaveLength(1);
  });

  it("rejects an expired intent", async () => {
    const s = await setup();
    const id = await prepare(s);
    s.store.intents.get(id)!.expires_at = new Date(Date.now() - 1);
    const r = await s.service.confirmSend(HASH, id, PIN);
    expect(r.code).toBe("intent_expired");
    expect(s.store.intents.get(id)!.status).toBe("expired");
    expect(s.chain.sends).toHaveLength(0);
  });

  it("rejects an intent created by another caller", async () => {
    const s = await setup();
    const id = await prepare(s);
    s.store.users.push({ ...s.store.users[0]!, id: "other-user", phone_hash: "ab".repeat(32) });
    const r = await s.service.confirmSend(Buffer.from("ab".repeat(32), "hex"), id, PIN);
    expect(r.code).toBe("intent_not_found");
    expect(s.store.intents.get(id)!.status).toBe("pending");
    expect(s.chain.sends).toHaveLength(0);
  });

  it("rejects a confirm for an unknown intent id", async () => {
    const s = await setup();
    const r = await s.service.confirmSend(HASH, "6f1c3a52-0f4e-4b8a-9d3e-2a7b6c5d4e3f", PIN);
    expect(r.code).toBe("intent_not_found");
  });
});

describe("retry safety", () => {
  it("never rebuilds while the old blockhash is valid, rebuilds once after it expires unseen", async () => {
    const s = await setup();
    s.chain.hold = "unknown"; // sent, but the cluster has not seen it
    const id = await prepare(s);
    const r = await s.service.confirmSend(HASH, id, PIN);
    expect(r.code).toBe("processing");
    const i = s.store.intents.get(id)!;
    expect(i.status).toBe("submitted");
    expect(i.signature).toBe("sig1");
    i.updated_at = new Date(Date.now() - 60_000);

    // Old blockhash still valid: many reconcile passes, no new tx.
    for (let k = 0; k < 5; k++) await s.service.reconcile();
    expect(s.chain.built.size).toBe(1);
    expect(s.store.intents.get(id)!.signature).toBe("sig1");

    // Seen but not yet confirmed (pending) after expiry: still no rebuild.
    s.chain.height = i.last_valid_block_height! + 1;
    s.chain.statuses.set("sig1", { state: "pending" });
    await s.service.reconcile();
    expect(s.chain.built.size).toBe(1);

    // Not found AND blockhash expired: exactly one rebuild with a new signature.
    s.chain.statuses.delete("sig1");
    s.chain.hold = null;
    await s.service.reconcile();
    expect(s.chain.built.size).toBe(2);
    const after = s.store.intents.get(id)!;
    expect(after.signature).toBe("sig2");
    after.updated_at = new Date(Date.now() - 60_000);
    await s.service.reconcile();
    expect(s.store.intents.get(id)!.status).toBe("confirmed");
    expect(s.chain.landed).toEqual(["sig2"]);
  });

  it("a held tx that later confirms is settled by the reconciler without a resend", async () => {
    const s = await setup();
    s.chain.hold = "pending";
    const id = await prepare(s);
    expect((await s.service.confirmSend(HASH, id, PIN)).code).toBe("processing");
    s.chain.settle("sig1");
    s.store.intents.get(id)!.updated_at = new Date(Date.now() - 60_000);
    await s.service.reconcile();
    expect(s.store.intents.get(id)!.status).toBe("confirmed");
    expect(s.chain.built.size).toBe(1);
    expect((await s.service.confirmSend(HASH, id, PIN)).code).toBe("sent");
  });

  it("a crash after claim but before signing is finished by the reconciler", async () => {
    const s = await setup();
    const id = await prepare(s);
    await s.store.transitionIntent(id, ["pending"], { status: "submitting" });
    s.store.intents.get(id)!.updated_at = new Date(Date.now() - 60_000);
    await s.service.reconcile();
    expect(s.chain.sends).toHaveLength(1);
    s.store.intents.get(id)!.updated_at = new Date(Date.now() - 60_000);
    await s.service.reconcile();
    expect(s.store.intents.get(id)!.status).toBe("confirmed");
  });
});

describe("error mapping", () => {
  it("CapExceeded -> daily_limit_reached with the remaining amount", async () => {
    const s = await setup();
    s.chain.vault.spentInWindow = 5_000_000n;
    s.chain.vault.windowStart = s.chain.time - 100;
    const r = await s.service.confirmSend(HASH, await prepare(s, "Abebe", "50"), PIN);
    expect(r).toMatchObject({ ok: false, code: "daily_limit_reached", data: { remaining: "15" } });
    expect(r.say).toContain("15 more test USDC");
    expect(s.chain.landed).toHaveLength(0);
  });

  it("with DEMO_SHOW_REJECTIONS the rejected tx lands and its signature is returned", async () => {
    const s = await setup({ demoShowRejections: true });
    const r = await s.service.confirmSend(HASH, await prepare(s, "Abebe", "50"), PIN);
    expect(r.code).toBe("daily_limit_reached");
    expect(r.data!.signature).toBe("sig1");
    expect(s.chain.sends).toEqual(["sig1"]);
    expect(s.store.feed.at(-1)).toMatchObject({ kind: "rejected", signature: "sig1" });
  });

  it("RecipientNotActive -> recipient_pending with seconds left", async () => {
    const s = await setup();
    expect((await s.service.addRecipient(HASH, "Chaltu")).code).toBe("recipient_pending");
    s.chain.time += 600;
    const r = await s.service.confirmSend(HASH, await prepare(s, "Chaltu", "1"), PIN);
    expect(r).toMatchObject({ code: "recipient_pending", data: { seconds_left: 3000 } });
  });

  it("Frozen -> wallet_frozen, including an intent confirmed after the freeze", async () => {
    const s = await setup();
    const id = await prepare(s);
    expect((await s.service.freezeWallet(HASH)).code).toBe("frozen");
    expect((await s.service.confirmSend(HASH, id, PIN)).code).toBe("wallet_frozen");
    expect(s.chain.landed).toHaveLength(0);
  });

  it("a contact missing from the on-chain list -> recipient_unknown", async () => {
    const s = await setup();
    const r = await s.service.confirmSend(HASH, await prepare(s, "Chaltu", "1"), PIN);
    expect(r.code).toBe("recipient_unknown");
  });
});

describe("add_recipient", () => {
  it("puts a known contact on chain as pending, and reports existing ones", async () => {
    const s = await setup();
    const r = await s.service.addRecipient(HASH, "chaltu");
    expect(r).toMatchObject({ ok: true, code: "recipient_pending", data: { seconds_left: 3600 } });
    expect((await s.service.addRecipient(HASH, "chaltu")).code).toBe("recipient_pending");
    expect((await s.service.addRecipient(HASH, "Abebe")).code).toBe("recipient_active");
    expect(s.chain.calls).toEqual(["add_recipient"]);
    expect((await s.service.addRecipient(HASH, "Nobody")).code).toBe("recipient_unknown");
  });
});
