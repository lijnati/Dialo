use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::RecipientAdded, state::*};

#[derive(Accounts)]
pub struct AddRecipient<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_add_recipient(ctx: Context<AddRecipient>, wallet: Pubkey) -> Result<()> {
    let signer = ctx.accounts.authority.key();
    let config = &ctx.accounts.config;
    let vault_key = ctx.accounts.vault.key();
    let vault = &mut ctx.accounts.vault;
    let now = Clock::get()?.unix_timestamp;

    // Operator is checked first so the operator key can never take the instant owner path (invariants 1, 2).
    let activates_at = if signer == config.operator {
        now.checked_add(config.new_recipient_delay_secs).ok_or(DialoError::MathOverflow)?
    } else if vault.is_owner(&signer) {
        now
    } else {
        return err!(DialoError::Unauthorized);
    };

    // Invariant 4.
    require!(!vault.frozen, DialoError::Frozen);
    require!(wallet != Pubkey::default() && wallet != vault_key, DialoError::InvalidRecipient);
    require!(!vault.recipients.iter().any(|r| r.wallet == wallet), DialoError::DuplicateRecipient);
    require!(vault.recipients.len() < MAX_RECIPIENTS, DialoError::RecipientListFull);

    vault.recipients.push(Recipient { wallet, activates_at });
    emit!(RecipientAdded { vault: vault_key, wallet, activates_at });
    Ok(())
}
