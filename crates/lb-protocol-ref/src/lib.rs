//! Afterlight's offline checkpoint model (design section 6.7).
//!
//! This is a planning calculation. Candidate public keys are hypothetical.
//! It verifies neither a ledger source nor proof of control and grants no authority.

pub mod recovery;

pub type Key = [u8; 32];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Signer {
    Ed25519(Key, u8),
    HashX(Key, u8),
    PreAuthTx(Key, u8),
}

pub struct Checkpoint<'a> {
    pub ledger: u32,
    pub account: Key,
    pub master_weight: u8,
    pub high_threshold: u8,
    /// Additional signers only. The master is represented separately.
    pub signers: &'a [Signer],
}

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    LateCheckpoint,
    TooManySigners,
    DuplicateKey,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Assessment {
    pub weight: u16,
    pub required: u8,
}

impl Assessment {
    pub fn shortfall(&self) -> u16 {
        u16::from(self.required).saturating_sub(self.weight)
    }
}

impl Checkpoint<'_> {
    /// Count each eligible checkpoint key once, regardless of repeated candidates.
    /// A checkpoint preceding the first public break can still contain silent changes.
    pub fn assess(&self, first_break: u32, candidates: &[Key]) -> Result<Assessment, Error> {
        if self.ledger > first_break {
            return Err(Error::LateCheckpoint);
        }
        if self.signers.len() > 20 {
            return Err(Error::TooManySigners);
        }

        let mut seen = std::collections::BTreeSet::new();
        let mut weight = 0_u16;
        let master = Signer::Ed25519(self.account, self.master_weight);
        for signer in std::iter::once(&master).chain(self.signers) {
            if let Signer::Ed25519(key, value) = signer {
                if !seen.insert(key) {
                    return Err(Error::DuplicateKey);
                }
                if candidates.contains(key) {
                    weight += u16::from(*value);
                }
            }
        }

        // Even a zero threshold must never allow recovery without a positive contribution.
        Ok(Assessment {
            weight,
            required: self.high_threshold.max(1),
        })
    }
}
