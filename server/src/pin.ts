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
