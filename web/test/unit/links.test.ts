import { describe, expect, it } from "vitest";
import { httpsUrl, proofUrl, threatModelUrl } from "@/components/landing/links";

const SIG = "vJpD2RRbvgweZjs5aTqKDBvwTr2k8qVnc5hh9naxsaMfdEQG41v6HA7RtWoj7KmiYY4VPDHP4ZabBCL8RuCbDV3";

describe("landing links never point at placeholders", () => {
  it("builds a devnet explorer URL only from a full signature", () => {
    expect(proofUrl(SIG)).toBe(`https://explorer.solana.com/tx/${SIG}?cluster=devnet`);
    expect(proofUrl(undefined)).toBeNull();
    expect(proofUrl("")).toBeNull();
    expect(proofUrl("vJpD2RRb")).toBeNull(); // short prefix
    expect(proofUrl("[SIGNATURE]")).toBeNull();
  });
  it("accepts only https URLs without template brackets", () => {
    expect(httpsUrl("https://github.com/lijnati/Dialo/")).toBe("https://github.com/lijnati/Dialo");
    expect(httpsUrl("[VIDEO_URL]")).toBeNull();
    expect(httpsUrl("http://example.com")).toBeNull();
    expect(httpsUrl("javascript:alert(1)")).toBeNull();
    expect(httpsUrl(undefined)).toBeNull();
  });
  it("threat model link only when the repo is known", () => {
    expect(threatModelUrl("https://github.com/x/y")).toBe("https://github.com/x/y/blob/main/docs/SECURITY.md");
    expect(threatModelUrl(null)).toBeNull();
  });
});
