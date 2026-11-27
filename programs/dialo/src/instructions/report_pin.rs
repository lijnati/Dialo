use anchor_lang::prelude::*;

use crate::{
    errors::DialoError,
    events::{PinFailed, VaultFrozen},
    state::*,
};

#[derive(Accounts)]
pub struct ReportPin<'info> {
    pub operator: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = operator @ DialoError::Unauthorized)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

// Invariant 5: only the verdict reaches the chain; the PIN itself is checked off chain.
pub fn handle_report_pin(ctx: Context<ReportPin>, ok: bool) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let operator = ctx.accounts.operator.key();
    let vault = &mut ctx.accounts.vault;
    if ok {
        vault.failed_pin_count = 0;
        return Ok(());
    }
    vault.failed_pin_count = vault.failed_pin_count.checked_add(1).ok_or(DialoError::MathOverflow)?;
    if vault.failed_pin_count >= PIN_LOCKOUT {
        vault.frozen = true;
        emit!(VaultFrozen { vault: vault_key, by: operator });
    } else {
        emit!(PinFailed { vault: vault_key, failed_pin_count: vault.failed_pin_count });
    }
    Ok(())
}
