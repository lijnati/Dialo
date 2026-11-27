use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::VaultFrozen, state::*};

#[derive(Accounts)]
pub struct Freeze<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_freeze(ctx: Context<Freeze>) -> Result<()> {
    let signer = ctx.accounts.authority.key();
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    // Freezing only tightens, so the operator may do it (invariant 1).
    require!(signer == ctx.accounts.config.operator || vault.is_owner(&signer), DialoError::Unauthorized);
    vault.frozen = true;
    emit!(VaultFrozen { vault: vault_key, by: signer });
    Ok(())
}
