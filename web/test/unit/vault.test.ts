import { BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import idl from "@/idl/dialo.json";
import { decodeVault } from "@/lib/vault";
import fixture from "./vault.devnet.fixture.json";

const data = Uint8Array.from(Buffer.from(fixture.dataBase64, "base64"));

describe("decodeVault", () => {
  it("matches Anchor's IDL decoder on real devnet bytes", () => {
    const ref = new BorshAccountsCoder(idl as Idl).decode("Vault", Buffer.from(data));
    const mine = decodeVault(data);
    expect(mine.owner).toBe(ref.owner.toBase58());
    expect(mine.dailyCap.toString()).toBe(ref.daily_cap.toString());
    expect(mine.spentInWindow.toString()).toBe(ref.spent_in_window.toString());
    expect(mine.windowStart).toBe(ref.window_start.toNumber());
    expect(mine.frozen).toBe(ref.frozen);
    expect(mine.pinLocked).toBe(ref.frozen && ref.failed_pin_count >= 3);
    expect(mine.recipients).toEqual(
      ref.recipients.map((r: { wallet: { toBase58(): string }; activates_at: { toNumber(): number } }) => ({ wallet: r.wallet.toBase58(), activatesAt: r.activates_at.toNumber() }))
    );
    expect(mine.recipients.length).toBeGreaterThan(0);
  });
  it("rejects a non-vault account", () => {
    const bad = data.slice();
    bad[0] ^= 0xff;
    expect(() => decodeVault(bad)).toThrow();
    expect(() => decodeVault(data.slice(0, 20))).toThrow();
  });
  it("the IDL copy in web/ equals the committed repo IDL", () => {
    const repo = path.resolve(__dirname, "../../../idl");
    for (const f of ["dialo.json", "dialo.ts"]) {
      let src: string;
      try {
        src = readFileSync(path.join(repo, f), "utf8");
      } catch {
        continue; // deployed from web/ alone: nothing to compare against
      }
      expect(readFileSync(path.resolve(__dirname, "../../idl", f), "utf8")).toBe(src);
    }
  });
});
