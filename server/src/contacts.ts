export const MAX_NICKNAME = 40;

/** NFKC, lowercase, trimmed, inner whitespace collapsed. Null if empty or too long. */
export function normalizeNickname(raw: string): string | null {
  const n = raw.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  return n.length > 0 && n.length <= MAX_NICKNAME ? n : null;
}

export type Match<T> = { kind: "one"; contact: T } | { kind: "none" } | { kind: "ambiguous"; options: T[] };

/** Exact nickname first; otherwise a unique word-prefix match ("abebe" finds "abebe kebede"). */
export function matchContact<T extends { nickname_norm: string }>(contacts: T[], query: string): Match<T> {
  const exact = contacts.find((c) => c.nickname_norm === query);
  if (exact) return { kind: "one", contact: exact };
  const partial = contacts.filter((c) => c.nickname_norm.startsWith(query + " "));
  if (partial.length === 1) return { kind: "one", contact: partial[0]! };
  if (partial.length > 1) return { kind: "ambiguous", options: partial };
  return { kind: "none" };
}
