use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::OwnerLinked, state::*};

#[derive(Accounts)]
pub struct LinkOwner<'info> {
    pub operator: Signer<'info>,
    // The new owner signs to prove they hold the key being linked.
    pub new_owner: Signer<'info>,
    // Invariant 1: an owner can raise caps, add instant recipients and unfreeze. Without the admin here, a
    // compromised operator could mint a fresh key, co-sign as "owner" on any unowned vault, and loosen every limit.
    pub admin: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED], bump = config.bump,
        has_one = operator @ DialoError::Unauthorized,
        has_one = admin @ DialoError::Unauthorized,
    )]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
}

pub fn handle_link_owner(ctx: Context<LinkOwner>, owner: Pubkey) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let config = &ctx.accounts.config;
    let vault = &mut ctx.accounts.vault;
    // Invariant 1: the owner is set once and never changed.
    require!(!vault.has_owner(), DialoError::OwnerAlreadyLinked);
    require!(owner == ctx.accounts.new_owner.key(), DialoError::InvalidOwner);
    require!(
        owner != Pubkey::default() && owner != config.operator && owner != config.admin,
        DialoError::InvalidOwner
    );
    vault.owner = owner;
    emit!(OwnerLinked { vault: vault_key, owner });
    Ok(())
}
