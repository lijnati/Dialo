use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::ConfigUpdated, state::*};

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    // One config per program: the fixed seed makes a second init fail.
    #[account(init, payer = payer, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_config(
    ctx: Context<InitializeConfig>,
    admin: Pubkey,
    operator: Pubkey,
    usdc_mint: Pubkey,
    default_daily_cap: u64,
    max_daily_cap: u64,
    new_recipient_delay_secs: i64,
) -> Result<()> {
    require!(default_daily_cap <= max_daily_cap, DialoError::InvalidConfig);
    require!(new_recipient_delay_secs >= 0, DialoError::InvalidConfig);
    require!(
        admin != Pubkey::default() && operator != Pubkey::default() && usdc_mint != Pubkey::default(),
        DialoError::InvalidConfig
    );

    ctx.accounts.config.set_inner(Config {
        admin,
        operator,
        usdc_mint,
        default_daily_cap,
        max_daily_cap,
        new_recipient_delay_secs,
        bump: ctx.bumps.config,
    });
    emit!(ConfigUpdated { operator, new_recipient_delay_secs });
    Ok(())
}
