import { createHmac, randomBytes, scrypt, timingSafeEqual } from "crypto";

const KEYLEN = 32;
export const PIN_RE = /^\d{4,6}$/;

function derive(pin: string, salt: Buffer, pepper: string): Promise<Buffer> {
  // Pepper first (HMAC), then a salted, memory-hard scrypt. A DB leak alone cannot brute force the PINs.
  const peppered = createHmac("sha256", pepper).update(pin, "utf8").digest();
  return new Promise((res, rej) => scrypt(peppered, salt, KEYLEN, (err, key) => (err ? rej(err) : res(key))));
}

export async function hashPin(pin: string, pepper: string): Promise<{ hash: string; salt: string }> {
  if (!PIN_RE.test(pin)) throw new Error("PIN must be 4 to 6 digits");
  const salt = randomBytes(16);
  return { hash: (await derive(pin, salt, pepper)).toString("hex"), salt: salt.toString("hex") };
}

export async function verifyPin(pin: string, hashHex: string, saltHex: string, pepper: string): Promise<boolean> {
  const expected = Buffer.from(hashHex, "hex");
  const got = await derive(pin, Buffer.from(saltHex, "hex"), pepper);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

const SPOKEN_DIGITS: Record<string, string> = {
  zero: "0",
  oh: "0",
  o: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};

/**
 * Spoken PIN mode: "one two three four", "1 2 3 4", "1-2-3-4", "one, two, three, four", "oh" -> digits.
 * Returns the input unchanged if any token is not a single digit or digit word ("double 4" is NOT supported),
 * so it simply fails verification and counts as a wrong attempt. Never log the input or output.
 */
export function normalizeSpokenPin(input: string): string {
  const tokens = input
    .toLowerCase()
    .split(/[\s,.-]+/)
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return input;
  let out = "";
  for (const t of tokens) {
    if (/^\d+$/.test(t)) out += t;
    else if (Object.prototype.hasOwnProperty.call(SPOKEN_DIGITS, t)) out += SPOKEN_DIGITS[t];
    else return input;
  }
  return out;
}
