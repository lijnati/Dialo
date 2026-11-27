use anchor_lang::prelude::*;

#[error_code]
pub enum DialoError {
    #[msg("Signer is not allowed to perform this action")]
    Unauthorized,
    #[msg("Vault is frozen")]
    Frozen,
    #[msg("Vault is not frozen")]
    NotFrozen,
    #[msg("Recipient is not in the vault's list")]
    RecipientNotFound,
    #[msg("Recipient is still inside its activation delay")]
    RecipientNotActive,
    #[msg("Recipient list is full")]
    RecipientListFull,
    #[msg("Recipient already exists")]
    DuplicateRecipient,
    #[msg("Recipient wallet is not allowed")]
    InvalidRecipient,
    #[msg("Transfer would exceed the daily cap")]
    CapExceeded,
    #[msg("Cap is above the configured ceiling")]
    CapAboveCeiling,
    #[msg("Operator can only lower the cap")]
    CannotRaiseCap,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Vault already has an owner")]
    OwnerAlreadyLinked,
    #[msg("Owner key is not allowed")]
    InvalidOwner,
    #[msg("Token mint does not match config")]
    InvalidMint,
    #[msg("Token account does not belong to the recipient")]
    InvalidTokenAccount,
    #[msg("Invalid config values")]
    InvalidConfig,
}
