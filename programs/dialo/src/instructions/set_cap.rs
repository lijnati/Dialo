use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::CapChanged, state::*};

#[derive(Accounts)]
pub struct SetCap<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_set_cap(ctx: Context<SetCap>, new_cap: u64) -> Result<()> {
    let signer = ctx.accounts.authority.key();
    let config = &ctx.accounts.config;
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;

    // Invariant 1: the operator path is checked first and can only lower.
    if signer == config.operator {
        require!(new_cap <= vault.daily_cap, DialoError::CannotRaiseCap);
    } else if vault.is_owner(&signer) {
        require!(new_cap <= config.max_daily_cap, DialoError::CapAboveCeiling);
    } else {
        return err!(DialoError::Unauthorized);
    }

    let old_cap = vault.daily_cap;
    vault.daily_cap = new_cap;
    emit!(CapChanged { vault: vault_key, old_cap, new_cap, by: signer });
    Ok(())
}
