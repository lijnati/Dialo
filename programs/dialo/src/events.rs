use anchor_lang::prelude::*;

#[event]
pub struct VaultCreated {
    pub vault: Pubkey,
    pub phone_hash: [u8; 32],
    pub daily_cap: u64,
}

#[event]
pub struct RecipientAdded {
    pub vault: Pubkey,
    pub wallet: Pubkey,
    pub activates_at: i64,
}

#[event]
pub struct RecipientRemoved {
    pub vault: Pubkey,
    pub wallet: Pubkey,
}

#[event]
pub struct Transferred {
    pub vault: Pubkey,
    pub recipient: Pubkey,
    pub amount: u64,
    pub call_id: [u8; 16],
}

#[event]
pub struct PinFailed {
    pub vault: Pubkey,
    pub failed_pin_count: u8,
}

#[event]
pub struct VaultFrozen {
    pub vault: Pubkey,
    pub by: Pubkey,
}

#[event]
pub struct VaultUnfrozen {
    pub vault: Pubkey,
    pub by: Pubkey,
}

#[event]
pub struct CapChanged {
    pub vault: Pubkey,
    pub old_cap: u64,
    pub new_cap: u64,
    pub by: Pubkey,
}

#[event]
pub struct OwnerLinked {
    pub vault: Pubkey,
    pub owner: Pubkey,
}

#[event]
pub struct ConfigUpdated {
    pub operator: Pubkey,
    pub new_recipient_delay_secs: i64,
}
