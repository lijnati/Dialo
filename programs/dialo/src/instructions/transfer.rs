use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

use crate::{errors::DialoError, events::Transferred, state::*};

#[derive(Accounts)]
pub struct Transfer<'info> {
    pub operator: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED], bump = config.bump,
        has_one = operator @ DialoError::Unauthorized,
        has_one = usdc_mint @ DialoError::InvalidMint,
    )]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [VAULT_SEED, vault.phone_hash.as_ref()], bump = vault.bump)]
    pub vault: Account<'info, Vault>,
    #[account(mint::token_program = token_program)]
    pub usdc_mint: InterfaceAccount<'info, Mint>,
    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_ata: InterfaceAccount<'info, TokenAccount>,
    /// CHECK: only the key is used, and it must match an active entry in vault.recipients.
    pub recipient: UncheckedAccount<'info>,
    // Invariant 2: funds can only land in the recipient's own account for the configured mint.
    #[account(
        mut,
        token::token_program = token_program,
        constraint = recipient_token_account.mint == usdc_mint.key() @ DialoError::InvalidMint,
        constraint = recipient_token_account.owner == recipient.key() @ DialoError::InvalidTokenAccount,
    )]
    pub recipient_token_account: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
}

pub fn handle_transfer(ctx: Context<Transfer>, amount: u64, call_id: [u8; 16]) -> Result<()> {
    let vault_key = ctx.accounts.vault.key();
    let recipient_key = ctx.accounts.recipient.key();
    let now = Clock::get()?.unix_timestamp;
    let vault = &mut ctx.accounts.vault;

    // Invariant 4.
    require!(!vault.frozen, DialoError::Frozen);
    require!(amount > 0, DialoError::InvalidAmount);

    // Invariant 2: known and past its delay.
    let r = vault
        .recipients
        .iter()
        .find(|r| r.wallet == recipient_key)
        .ok_or(DialoError::RecipientNotFound)?;
    require!(now >= r.activates_at, DialoError::RecipientNotActive);

    // Invariant 3: fixed 24h window, checked math throughout.
    let elapsed = now.checked_sub(vault.window_start).ok_or(DialoError::MathOverflow)?;
    if elapsed >= WINDOW_SECS {
        vault.window_start = now;
        vault.spent_in_window = 0;
    }
    let new_spent = vault.spent_in_window.checked_add(amount).ok_or(DialoError::MathOverflow)?;
    require!(new_spent <= vault.daily_cap, DialoError::CapExceeded);

    // Committed before the CPI so any re-entrant call already sees this spend.
    vault.spent_in_window = new_spent;

    let phone_hash = vault.phone_hash;
    let bump = [vault.bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, phone_hash.as_ref(), &bump];
    let signer_seeds = &[seeds];
    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.vault_ata.to_account_info(),
                mint: ctx.accounts.usdc_mint.to_account_info(),
                to: ctx.accounts.recipient_token_account.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
        ctx.accounts.usdc_mint.decimals,
    )?;

    emit!(Transferred { vault: vault_key, recipient: recipient_key, amount, call_id });
    Ok(())
}
