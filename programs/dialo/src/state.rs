use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const VAULT_SEED: &[u8] = b"vault";
pub const MAX_RECIPIENTS: usize = 8;
pub const WINDOW_SECS: i64 = 86_400;
pub const PIN_LOCKOUT: u8 = 3;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub operator: Pubkey,
    pub usdc_mint: Pubkey,
    pub default_daily_cap: u64,
    pub max_daily_cap: u64,
    pub new_recipient_delay_secs: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    /// HMAC of the E.164 number, computed off chain with a server secret (invariant 5).
    pub phone_hash: [u8; 32],
    /// Pubkey::default() means no owner linked.
    pub owner: Pubkey,
    pub daily_cap: u64,
    pub window_start: i64,
    pub spent_in_window: u64,
    pub frozen: bool,
    pub failed_pin_count: u8,
    #[max_len(8)]
    pub recipients: Vec<Recipient>,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, PartialEq, Eq, Debug)]
pub struct Recipient {
    pub wallet: Pubkey,
    pub activates_at: i64,
}

impl Vault {
    pub fn has_owner(&self) -> bool {
        self.owner != Pubkey::default()
    }

    pub fn is_owner(&self, key: &Pubkey) -> bool {
        self.has_owner() && self.owner == *key
    }
}
