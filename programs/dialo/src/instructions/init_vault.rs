use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_interface::{Mint, TokenAccount, TokenInterface},
};

use crate::{errors::DialoError, events::VaultCreated, state::*};

#[derive(Accounts)]
#[instruction(phone_hash: [u8; 32])]
pub struct InitVault<'info> {
    #[account(mut)]
    pub operator: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED], bump = config.bump,
        has_one = operator @ DialoError::Unauthorized,
        has_one = usdc_mint @ DialoError::InvalidMint,
    )]
    pub config: Account<'info, Config>,
    // Invariant 5: seeds use the off-chain HMAC, never the raw number.
    #[account(init, payer = operator, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED, phone_hash.as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    #[account(mint::token_program = token_program)]
    pub usdc_mint: InterfaceAccount<'info, Mint>,
    // Invariant 6: the vault PDA is the token authority, so no private key can sign for these funds.
    #[account(
        init, payer = operator,
        associated_token::mint = usdc_mint,
        associated_token::authority = vault,
        associated_token::token_program = token_program,
    )]
    pub vault_ata: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_vault(ctx: Context<InitVault>, phone_hash: [u8; 32]) -> Result<()> {
    let daily_cap = ctx.accounts.config.default_daily_cap;
    ctx.accounts.vault.set_inner(Vault {
        phone_hash,
        owner: Pubkey::default(),
        daily_cap,
        window_start: 0,
        spent_in_window: 0,
        frozen: false,
        failed_pin_count: 0,
        recipients: Vec::new(),
        bump: ctx.bumps.vault,
    });
    emit!(VaultCreated { vault: ctx.accounts.vault.key(), phone_hash, daily_cap });
    Ok(())
}
