# M1 report: dialo Anchor program

Date: 27 Nov 2026. Toolchain: Anchor CLI 1.2.2, anchor-lang / anchor-spl 1.2.2, Solana CLI 4.4.1 (Agave), rustc 1.100.0, Node 22.22.1. Built and tested inside WSL Ubuntu 26.04; the repo lives on `F:`.

## 1. What was built

Program `dialo` (`programs/dialo/src`): one file per instruction under `instructions/`, plus `state.rs`, `errors.rs`, `events.rs`.

Accounts (all `#[derive(InitSpace)]`, bump stored, no floats):

- `Config` PDA `["config"]`: admin, operator, usdc_mint, default_daily_cap, max_daily_cap, new_recipient_delay_secs, bump.
- `Vault` PDA `["vault", phone_hash]`: phone_hash (off-chain HMAC), owner (default = none), daily_cap, window_start, spent_in_window, frozen, failed_pin_count, recipients (`#[max_len(8)]`), bump.
- Vault token account: ATA of the vault PDA for `config.usdc_mint`, created in `init_vault`, authority = vault PDA.

Instructions: `initialize_config`, `update_config` (admin), `init_vault` (operator), `add_recipient` / `remove_recipient` (operator or owner), `transfer` (operator), `report_pin` (operator), `freeze` (operator or owner), `unfreeze` (owner or admin, never operator), `set_cap` (operator lower only, owner up to ceiling), `link_owner` (operator + new owner + admin, see deviations). No other instructions.

Errors: all 18 required `DialoError` variants. Events: all 10 required (`VaultCreated`, `RecipientAdded`, `RecipientRemoved`, `Transferred`, `PinFailed`, `VaultFrozen`, `VaultUnfrozen`, `CapChanged`, `OwnerLinked`, `ConfigUpdated`).

Test harness: **LiteSVM** (npm `litesvm` 1.6.2), TypeScript + mocha via `anchor test`. Why: it runs the compiled `.so` in-process, `setClock` gives exact time travel (needed for the 86399/86400 window boundary and the recipient delay), every test gets a fresh VM in ~200 ms, and it is Anchor 1.x's default harness. solana-bankrun was not needed. litesvm 1.x speaks `@solana/kit` types, so `tests/harness.ts` converts Anchor's web3.js v1 transactions to the kit wire format (about 8 lines).

## 2. Test results (real output)

`anchor test` (final run, after the mutation check restored the code):

```
  1. config and vault
    ✔ creates config and vault (happy path)
    ✔ rejects a duplicate init_vault
    ✔ rejects a second initialize_config
    ✔ rejects invalid config: default cap above max
    ✔ rejects invalid config: negative delay
    ✔ only the operator can init a vault
  2. transfer happy path
    ✔ moves balances exactly and emits Transferred with the call_id
  3. cap (invariant 3)
    ✔ exactly the cap passes
    ✔ cap + 1 fails with CapExceeded
    ✔ two transfers that together exceed the cap fail on the second
  4. window (invariant 3)
    ✔ does not reset at 86399 seconds, resets at 86400
  5. recipient rules (invariant 2)
    ✔ unknown recipient fails
    ✔ pending recipient fails, passes after the delay
    ✔ duplicate add fails
    ✔ the 9th recipient fails
    ✔ vault key as recipient fails
    ✔ remove_recipient removes and then transfer fails
  6. authorization
    ✔ non-operator cannot transfer, add a recipient, or report a PIN
    ✔ after update_config rotates the operator, the old operator fails
    ✔ invariant 7: admin cannot move funds
    ✔ invariant 1: operator cannot call update_config (cannot shorten delay or self-rotate)
    ✔ update_config rejects a negative delay
  7. freeze (invariant 4)
    ✔ frozen blocks transfer and add_recipient but not remove_recipient
    ✔ three failed PIN reports freeze the vault
    ✔ a successful PIN report resets the counter
    ✔ invariant 1: the operator cannot unfreeze
    ✔ the owner can unfreeze and the counter resets
    ✔ the admin can unfreeze; unfreezing an unfrozen vault fails
    ✔ a stranger cannot unfreeze
  8. cap changes (invariant 1)
    ✔ operator can lower but not raise
    ✔ owner can raise up to max_daily_cap and not above
    ✔ a stranger cannot set the cap
  9. owner (invariant 1)
    ✔ link_owner requires operator, new owner and admin signatures
    ✔ a compromised operator cannot link a self-made owner key and then loosen limits
    ✔ a second link fails (owner can never be changed)
    ✔ owner cannot be the operator or admin key
    ✔ owner add_recipient is instant
  10. token safety (invariants 2, 3)
    ✔ wrong mint fails
    ✔ a recipient token account owned by someone else fails
    ✔ amount 0 fails
    ✔ amounts near u64::MAX fail with MathOverflow and never wrap
    ✔ a substituted vault ATA fails
  11. direct theft attempt (invariant 6)
    ✔ an SPL transfer out of the vault ATA signed by the operator fails
    ✔ vault ATA authority is the off-curve vault PDA
  invariant 5: no PIN or phone number on chain
    ✔ vault data holds only the HMAC, never the raw number, and no PIN field exists
  12. compute units
      transfer CU: 15202
    ✔ transfer uses under 100,000 CU (full 8-recipient list, last entry)

  46 passing (11s)
```

Other gates:

- `anchor build`: success, **0 warnings** from the program crate.
- `cargo clippy -p dialo --all-targets -- -D warnings`: clean (`Finished dev profile`).
- `tsc -p tsconfig.json` (tests + scripts): clean.
- `prettier --check "tests/**/*.ts" "scripts/**/*.ts"`: "All matched files use Prettier code style!"
- Production build = `anchor build` (release SBF, `overflow-checks = true`, LTO): `target/deploy/dialo.so`, 251,040 bytes.

Mutation check (proof the tests bite): I replaced `require!(new_spent <= vault.daily_cap, ...)` with a comment, rebuilt, and ran the suite: **43 passing, 3 failing** (`cap + 1 fails with CapExceeded`, `two transfers that together exceed the cap...`, `does not reset at 86399...`). After restoring the line: 46 passing.

### Invariant to test mapping

| # | Invariant | Named tests |
|---|---|---|
| 1 | Operator can only tighten | `operator can lower but not raise`; `invariant 1: the operator cannot unfreeze`; `invariant 1: operator cannot call update_config (cannot shorten delay or self-rotate)`; `a compromised operator cannot link a self-made owner key and then loosen limits`; `a second link fails (owner can never be changed)`; `link_owner requires operator, new owner and admin signatures` |
| 2 | Only active recipients, only their account for the mint | `unknown recipient fails`; `pending recipient fails, passes after the delay`; `remove_recipient removes and then transfer fails`; `a recipient token account owned by someone else fails`; `wrong mint fails`; `vault key as recipient fails` |
| 3 | Spend per window never exceeds cap, checked math | `exactly the cap passes`; `cap + 1 fails with CapExceeded`; `two transfers that together exceed the cap fail on the second`; `does not reset at 86399 seconds, resets at 86400`; `amounts near u64::MAX fail with MathOverflow and never wrap` |
| 4 | Frozen vault cannot transfer or add recipients | `frozen blocks transfer and add_recipient but not remove_recipient`; `three failed PIN reports freeze the vault` |
| 5 | No PIN, PIN hash, or raw phone on chain | `vault data holds only the HMAC, never the raw number, and no PIN field exists` |
| 6 | Vault token authority is the PDA, no private key | `an SPL transfer out of the vault ATA signed by the operator fails`; `vault ATA authority is the off-curve vault PDA`; `a substituted vault ATA fails` |
| 7 | Admin can rotate operator and tune config, cannot move funds | `invariant 7: admin cannot move funds`; `after update_config rotates the operator, the old operator fails` |

## 3. Compute units

`transfer` with a full 8-entry recipient list, paying the last entry (worst-case linear scan), including the `transfer_checked` CPI: **15,202 CU** (asserted `< 100,000`). Measured in LiteSVM; devnet CU was not separately recorded.

## 4. Devnet

- Program ID: [`GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk`](https://explorer.solana.com/address/GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk?cluster=devnet)
- Config PDA: `DEKnydgjeP4RLfrVE1sZS5dKEuVwKeNzvXzGjgCX8ACH` (default cap 20, max cap 100, delay 3600 s)
- Test mint, **test USDC (self-made devnet mint, not real USDC)**, 6 decimals: `GmmnYj5rDFbtXd13wTP5kfPXup4x8kqbwPdaf26frm17`
- Admin: `E9yzJr6Psg7oYJTy17ciYWMWjD7AixMc4G2BNu3AwnEm`; operator: `2ded7Bxj8rVCGoMQRYVVmEYhjY3JxfDKLYa7xW11upFg`
- Demo vault `622fK7oHBdNeovNC8VguKgUqhQYVcCDVBXGVXKvqycck` (HMAC of a fake demo number), funded with 100 test USDC
- **Successful transfer** (5 test USDC): [`3VRSi3sY...6WiQ5wu`](https://explorer.solana.com/tx/3VRSi3sYewntn6PKEbF82e6Y2wVuXVjVxSVv5He3GaVTE3aN2UpUhpMvivvkXZijEMzHN71HrWnHe5dug6WiQ5wu?cluster=devnet)
- **Rejected transfer** (50 test USDC, `CapExceeded`): [`26BQMACG...1kVm8`](https://explorer.solana.com/tx/26BQMACGFhodcJsAhUNNcPbJrgKFNZzU8ViRUyxJJTeSXhFchuj1Uxq9eU76bpHgDt8Umbkk27DtTiCyCLN1kVm8?cluster=devnet)
- Setup txs: initialize_config `4aYmgfcZ...ZDGBo`, init_vault `2MqS6eqT...224Lav`, link_owner `3eA4CeSN...b3mHRmEi`, add_recipient `5jLyYUZs...Mpn9t6`.

All addresses are machine-readable in `idl/devnet.json` and `idl/test-mint.devnet.json`. The IDL is also published on chain (Anchor metadata account `BERzbkVr2FthvxLZxyRQtakYqBbzgQJEuBCeegCYNdv2`). Committed IDL and types: `idl/dialo.json`, `idl/dialo.ts`.

Keys (none in git): deployer/admin and program upgrade authority = WSL `~/.config/solana/id.json`; operator, demo owner, demo recipient = WSL `~/.config/dialo/*.json`; program keypair = `target/deploy/dialo-keypair.json` (gitignored). **Back up the program keypair and id.json.** Losing them loses upgrade and admin rights on devnet.

## 5. Deviations from the prompt

1. **`link_owner` also requires the admin signature, and the owner cannot be the admin key.** The spec wanted operator + new owner. That breaks invariant 1. A compromised operator can generate a fresh key, sign as both "operator" and "new owner" on any unowned vault, then use owner powers: raise the cap to `max_daily_cap`, add instant recipients, unfreeze. Requiring the admin closes that path. Test: `a compromised operator cannot link a self-made owner key and then loosen limits`. M2 impact: linking an owner is an admin-approved action, so the admin key must not be the hot server key.
2. Extra input validation: `initialize_config` rejects default pubkeys for admin, operator, and mint. `update_config` rejects a default operator. `add_recipient` rejects the default pubkey.
3. Anchor 1.x API: the TS client is `@anchor-lang/core` (not `@coral-xyz/anchor`), and `CpiContext::new_with_signer` takes the program ID. Handlers are named `handle_<ix>`, which avoids an ambiguous-glob-reexport warning.
4. **Test-first order was not literal.** No Solana toolchain existed on the machine, and installing it took about 2 hours (GitHub API rate limit on `avm`, broken WSL DNS). So the tests and program were written in parallel before anything could compile. As evidence the tests are real, I added the mutation check in section 2.
5. Files outside the listed scope, needed as project plumbing: `.gitignore`, `tsconfig.json`, `.prettierrc`, `yarn.lock`. `server/`, `web/`, other `docs/`, and `CLAUDE.md` were not touched.
6. `package.json` has dev dependencies only, as required. The `@anchor-lang/core` dependency that Anchor's template puts under `dependencies` went under `devDependencies`.
7. Environment: WSL's auto-generated resolver (172.20.64.1) kept failing, so I temporarily overwrote `/etc/resolv.conf` with 1.1.1.1/8.8.8.8 (backup at `/root/resolv.conf.wsl-backup`). WSL regenerates it on restart.

## 6. Known limitations

- **Boundary burst (stated honestly): the window is fixed, not rolling.** A caller can spend the full `daily_cap` just before a window ends and the full cap again right after it rolls, so **worst case is 2x daily_cap within 24 hours**. The window starts at the first transfer after a gap of 24 h or more, so it does not line up with midnight.
- A compromised operator can still drain up to `daily_cap` per window to any **already-active** recipient. It can also add an attacker wallet as a recipient, which becomes spendable after `new_recipient_delay_secs` (3600 s on devnet). The defenses are the cap, the delay, the dashboard (M4) showing pending recipients, and owner/admin `remove_recipient` and `freeze`.
- An admin compromise is operator-level power: the admin can rotate the operator to a key it holds, then spend within caps. The admin still cannot raise a vault's cap, skip the recipient delay, or bypass a freeze it has not lifted itself. Keep the admin key cold.
- `initialize_config` has no gate: whoever calls it first after a fresh deploy becomes admin. On devnet the deploy script initialized right after deploy, so config is ours (`admin = E9yz…`). Gating it on the program's upgrade authority is a post-hackathon fix.
- Classic SPL Token is tested. Token-2022 mints pass the type checks, but a Token-2022 mint with a transfer hook would fail the CPI (no extra accounts are passed). The admin picks the mint, so this is not attacker controlled.
- `report_pin(false)` keeps counting past 3 while frozen and errors with `MathOverflow` at 255. Harmless, because the vault is already frozen.

## 7. Self-review (security)

| Area | Finding | Action |
|---|---|---|
| Signer checks | Every state-changing instruction has a `Signer` and an explicit role check (`has_one` or a key comparison). Stranger tests exist for transfer, add/remove recipient, report_pin, freeze, unfreeze, set_cap, init_vault, update_config. | None needed |
| Operator loosening a limit | **link_owner let the operator self-link a sock-puppet owner** (operator + fresh key), which unlocks raise-cap, instant recipients, and unfreeze. | **Fixed**: admin co-signature required, plus a test. Deviation 1 |
| Operator loosening, role overlap | After a rotation the operator key could equal an existing owner key. Operator checks run first in `add_recipient` and `set_cap`, and `unfreeze` rejects the operator outright, so the restrictive path always wins. | By design, with comments in code |
| Account substitution: vault | Every vault use re-derives `["vault", vault.phone_hash]` with the stored bump. | None needed |
| Account substitution: vault ATA | `associated_token::{mint, authority = vault, token_program}` constraint. Test `a substituted vault ATA fails`. | None needed |
| Account substitution: mint | `config has_one usdc_mint` plus `mint::token_program`. Test `wrong mint fails` covers both the swapped mint and the swapped recipient account. | None needed |
| Account substitution: recipient account | `mint == config mint` and `owner == recipient`, and the recipient must be in `vault.recipients`. Test `...owned by someone else fails`. | None needed |
| PDA seed collisions | `["config"]` (one 6-byte seed) vs `["vault", 32 bytes]`. Different seed counts and lengths, so no collision. phone_hash is an HMAC with a server secret, so outsiders cannot precompute vault addresses. | None needed |
| State after CPI | `spent_in_window` is written before `transfer_checked`, and nothing is written after the CPI except the event. | None needed |
| Integer overflow | `checked_add` / `checked_sub` everywhere, and `overflow-checks = true` in release. No `as` casts, `unwrap`, or `expect` in program code. Test at `u64::MAX`. | None needed |
| Reentrancy via token hooks | The SVM forbids indirect re-entry into dialo, state is committed before the CPI, and hook mints fail the CPI anyway. | None needed |
| Close / realloc | No close or realloc instructions. The vault is allocated at max size (8 recipients) at init. | None needed |
| Config front-run | Anyone could call `initialize_config` first after a fresh deploy (also flagged by an automated commit review). | Mitigated operationally: the deploy script inits immediately, then fetches config and aborts if admin, mint, or operator are not ours. Devnet config is verified as ours. An on-chain upgrade-authority gate (`program_data.upgrade_authority_address == payer`) is deferred: it needs upgradeable-loader program setup in the LiteSVM harness. Post-hackathon (section 6) |
| PIN data | Only a boolean verdict reaches the chain; there is no PIN field in the IDL (tested). | None needed |

## 8. Verdict: **GO for M2**

All 46 tests pass, all 7 invariants map to named tests, the build is warning-free and clippy-clean, and transfer costs 15,202 CU. The program is live on devnet, and both a successful and a CapExceeded-rejected transfer are visible on the explorer. Things M2 must carry forward:

- `link_owner` needs the admin signature. Do not put the admin key on the server.
- Load the operator key from WSL `~/.config/dialo/operator-devnet.json` into the server's env/secret store.
- Read program addresses from `idl/devnet.json`.
