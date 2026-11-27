use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;

use instructions::*;

declare_id!("GzuuxeXZgZ1BQ8nv3JGq6YMv2Mqeav5Zr38MiCTUyHLk");

#[program]
pub mod dialo {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        admin: Pubkey,
        operator: Pubkey,
        usdc_mint: Pubkey,
        default_daily_cap: u64,
        max_daily_cap: u64,
        new_recipient_delay_secs: i64,
    ) -> Result<()> {
        handle_initialize_config(
            ctx,
            admin,
            operator,
            usdc_mint,
            default_daily_cap,
            max_daily_cap,
            new_recipient_delay_secs,
        )
    }

    pub fn update_config(ctx: Context<UpdateConfig>, new_operator: Option<Pubkey>, new_delay_secs: Option<i64>) -> Result<()> {
        handle_update_config(ctx, new_operator, new_delay_secs)
    }

    pub fn init_vault(ctx: Context<InitVault>, phone_hash: [u8; 32]) -> Result<()> {
        handle_init_vault(ctx, phone_hash)
    }

    pub fn add_recipient(ctx: Context<AddRecipient>, wallet: Pubkey) -> Result<()> {
        handle_add_recipient(ctx, wallet)
    }

    pub fn remove_recipient(ctx: Context<RemoveRecipient>, wallet: Pubkey) -> Result<()> {
        handle_remove_recipient(ctx, wallet)
    }

    pub fn transfer(ctx: Context<Transfer>, amount: u64, call_id: [u8; 16]) -> Result<()> {
        handle_transfer(ctx, amount, call_id)
    }

    pub fn report_pin(ctx: Context<ReportPin>, ok: bool) -> Result<()> {
        handle_report_pin(ctx, ok)
    }

    pub fn freeze(ctx: Context<Freeze>) -> Result<()> {
        handle_freeze(ctx)
    }

    pub fn unfreeze(ctx: Context<Unfreeze>) -> Result<()> {
        handle_unfreeze(ctx)
    }

    pub fn set_cap(ctx: Context<SetCap>, new_cap: u64) -> Result<()> {
        handle_set_cap(ctx, new_cap)
    }

    pub fn link_owner(ctx: Context<LinkOwner>, owner: Pubkey) -> Result<()> {
        handle_link_owner(ctx, owner)
    }
}
