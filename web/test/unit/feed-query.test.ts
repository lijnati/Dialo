import { describe, expect, it } from "vitest";
import { vaultFeedFilter } from "@/lib/supabase";

const SIG = "4n8N4QLDr3TDYsYJHLTiqZpDG7rpENjVBsz86BCQ62hJAQ3ERxtnyV4Jfg4yG7De4i5qWbxBkv8QUGVv2JkzDbd5";

describe("vaultFeedFilter (feed rows are selected per vault, M5 regression)", () => {
  it("selects by the vault's signatures or its short address", () =>
    expect(vaultFeedFilter(new Set([SIG]), "2hzH…U5rC")).toBe(`label.like.*2hzH…U5rC*,signature.in.(${SIG})`));
  it("with no signatures, only the label clause", () =>
    expect(vaultFeedFilter(new Set(), "2hzH…U5rC")).toBe("label.like.*2hzH…U5rC*"));
  it("drops anything that is not base58, so the filter cannot be broken out of", () =>
    expect(vaultFeedFilter(new Set(["a,b)", SIG]), "x")).toBe(`label.like.*x*,signature.in.(${SIG})`));
  it("caps at 100 signatures", () => {
    const many = new Set(Array.from({ length: 150 }, (_, i) => SIG.slice(0, 80) + String(i).padStart(8, "0").replace(/\d/g, (d) => "ABCDEFGHJK"[Number(d)]!)));
    expect(vaultFeedFilter(many, "x").split(",").length).toBe(101);
  });
});
