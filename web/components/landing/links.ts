// Public links for the landing page. Every value is optional: an unset or malformed value hides its link, so the
// page never points at a placeholder or an invented transaction.
import { explorerAddress, explorerTx } from "@/lib/format";

const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,88}$/;

/** Explorer URL for a full transaction signature, or null. */
export function proofUrl(sig: string | undefined): string | null {
  const s = (sig ?? "").trim();
  return SIG.test(s) ? explorerTx(s) : null;
}

/** An https URL, or null (no javascript:, no http, no placeholder text). */
export function httpsUrl(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !/[\[\]<>]/.test(s) ? u.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

/** Literal process.env reads so Next inlines them at build time. */
export const links = {
  video: httpsUrl(process.env.NEXT_PUBLIC_VIDEO_URL),
  repo: httpsUrl(process.env.NEXT_PUBLIC_REPO_URL),
  proofCap: proofUrl(process.env.NEXT_PUBLIC_PROOF_CAP_TX),
  proofPending: proofUrl(process.env.NEXT_PUBLIC_PROOF_PENDING_TX),
  proofFreeze: proofUrl(process.env.NEXT_PUBLIC_PROOF_FREEZE_TX),
  program: process.env.NEXT_PUBLIC_PROGRAM_ID ? explorerAddress(process.env.NEXT_PUBLIC_PROGRAM_ID) : null,
};

export function threatModelUrl(repo: string | null): string | null {
  return repo ? `${repo}/blob/main/docs/SECURITY.md` : null;
}
