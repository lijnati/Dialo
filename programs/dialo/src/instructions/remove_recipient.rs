use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::RecipientRemoved, state::*};

#[derive(Accounts)]
pub struct RemoveRecipient<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_remove_recipient(ctx: Context<RemoveRecipient>, wallet: Pubkey) -> Result<()> {
    let signer = ctx.accounts.authority.key();
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    require!(signer == ctx.accounts.config.operator || vault.is_owner(&signer), DialoError::Unauthorized);

    // Removing only tightens policy, so it stays allowed while frozen.
    let idx = vault
        .recipients
        .iter()
        .position(|r| r.wallet == wallet)
        .ok_or(DialoError::RecipientNotFound)?;
    vault.recipients.remove(idx);
    emit!(RecipientRemoved { vault: vault_key, wallet });
    Ok(())
}
