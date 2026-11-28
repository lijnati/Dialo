// Public, browser-safe config only. Each read must be a literal process.env.NEXT_PUBLIC_* so Next inlines it.
export const config = {
  rpcUrl: process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "",
  programId: process.env.NEXT_PUBLIC_PROGRAM_ID ?? "",
  vault: process.env.NEXT_PUBLIC_DEMO_VAULT ?? "",
  mint: process.env.NEXT_PUBLIC_MINT ?? "",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export function configProblems(): string[] {
  const missing = Object.entries(config)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (/mainnet/i.test(config.rpcUrl)) missing.push("rpcUrl must be devnet");
  return missing;
}
