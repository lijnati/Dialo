import { describe, expect, it } from "vitest";
import { filledSegments } from "@/components/pixel/segments";

const U = 1_000_000n; // 6 decimals

describe("filledSegments", () => {
  it("is exact on whole units", () => expect(filledSegments(5n * U, 20n * U, 20)).toBe(5));
  it("rounds down, never up", () => {
    expect(filledSegments(20n * U - 1n, 20n * U, 20)).toBe(19);
    expect(filledSegments(1n, 20n * U, 20)).toBe(0);
  });
  it("is 0 for nothing spent or a zero cap", () => {
    expect(filledSegments(0n, 20n * U, 20)).toBe(0);
    expect(filledSegments(5n * U, 0n, 20)).toBe(0);
  });
  it("caps at n", () => expect(filledSegments(30n * U, 20n * U, 20)).toBe(20));
});
