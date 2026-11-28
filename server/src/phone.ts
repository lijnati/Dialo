import { createHmac } from "crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

/** Returns the E.164 form, or null if the input is not a valid international number. */
export function normalizePhone(raw: string): string | null {
  const p = parsePhoneNumberFromString(raw.trim());
  return p && p.isValid() ? p.number : null;
}

/** HMAC-SHA256(key, e164): 32 bytes, the on-chain vault seed (invariant 5). */
export function phoneHash(key: string, e164: string): Buffer {
  return createHmac("sha256", key).update(e164, "utf8").digest();
}
