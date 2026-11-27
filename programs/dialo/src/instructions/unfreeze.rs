use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::VaultUnfrozen, state::*};

#[derive(Accounts)]
pub struct Unfreeze<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_unfreeze(ctx: Context<Unfreeze>) -> Result<()> {
    let signer = ctx.accounts.authority.key();
    let config = &ctx.accounts.config;
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    // Invariant 1: the operator key can never unfreeze, even if it is also the admin key.
    require!(signer != config.operator, DialoError::Unauthorized);
    require!(signer == config.admin || vault.is_owner(&signer), DialoError::Unauthorized);
    require!(vault.frozen, DialoError::NotFrozen);
    vault.frozen = false;
    vault.failed_pin_count = 0;
    emit!(VaultUnfrozen { vault: vault_key, by: signer });
    Ok(())
}
