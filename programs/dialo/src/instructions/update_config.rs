use anchor_lang::prelude::*;

use crate::{errors::DialoError, events::ConfigUpdated, state::*};

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub admin: Signer<'info>,
    // Invariant 7: only the admin tunes config, and this account set holds no token accounts, so it cannot move funds.
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ DialoError::Unauthorized)]
    pub config: Account<'info, Config>,
}

pub fn handle_update_config(ctx: Context<UpdateConfig>, new_operator: Option<Pubkey>, new_delay_secs: Option<i64>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    if let Some(op) = new_operator {
        require!(op != Pubkey::default(), DialoError::InvalidConfig);
        config.operator = op;
    }
    if let Some(delay) = new_delay_secs {
        require!(delay >= 0, DialoError::InvalidConfig);
        config.new_recipient_delay_secs = delay;
    }
    emit!(ConfigUpdated {
        operator: config.operator,
        new_recipient_delay_secs: config.new_recipient_delay_secs,
    });
    Ok(())
}
