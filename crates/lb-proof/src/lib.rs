//! Native proof boundary. Callers supply an independently constructed claim.
use ed25519_pokos::{deserialize_proof, gen_pokos, public_key, serialize_proof, verify_pokos};
use lb_crypto::{ContextInputs, pokos_context_preimage, statement_preimage};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

pub const MAX_PROOF: usize = 90_000;
pub fn context(claim: &ContextInputs) -> [u8; 32] {
    Sha256::digest(pokos_context_preimage(claim)).into()
}

pub fn prove(seed: &Zeroizing<[u8; 32]>, claim: &ContextInputs) -> Result<Vec<u8>, &'static str> {
    if public_key(seed) != claim.signer {
        return Err("seed does not match signer");
    }
    let proof = gen_pokos(seed, context(claim)).map_err(|_| "proving failed")?;
    let bytes = serialize_proof(&proof);
    verify(&bytes, claim)?;
    Ok(bytes)
}

/// Returns the verified statement digest, never a caller-supplied digest.
pub fn verify(bytes: &[u8], claim: &ContextInputs) -> Result<[u8; 32], &'static str> {
    if !(145..=MAX_PROOF).contains(&bytes.len()) {
        return Err("invalid proof size");
    }
    let ctx = context(claim);
    std::panic::catch_unwind(|| {
        let proof = deserialize_proof(bytes).map_err(|_| "malformed proof")?;
        verify_pokos(&proof, &claim.signer, &ctx).map_err(|_| "proof rejected")?;
        Ok(Sha256::digest(statement_preimage(
            &proof.statement.commit_of_seed,
            &claim.signer,
            &ctx,
        ))
        .into())
    })
    .map_err(|_| "invalid proof")?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn claim() -> ContextInputs {
        ContextInputs {
            network_id: [1; 32],
            succession: [2; 32],
            account: [3; 32],
            signer: [4; 32],
            config_hash: [5; 32],
            successor_hash: [6; 32],
            recovery_epoch: 7,
            migration_nonce: 8,
        }
    }
    #[test]
    fn invalid_inputs_fail_before_proving() {
        let c = claim();
        assert!(prove(&Zeroizing::new([0; 32]), &c).is_err());
        for size in [0, 144, 145, MAX_PROOF, MAX_PROOF + 1] {
            assert!(verify(&vec![0; size], &c).is_err());
        }
    }
    #[test]
    fn all_fields_bind() {
        let c = claim();
        let other = [0; 32];
        for changed in [
            ContextInputs {
                network_id: other,
                ..c
            },
            ContextInputs {
                succession: other,
                ..c
            },
            ContextInputs {
                account: other,
                ..c
            },
            ContextInputs { signer: other, ..c },
            ContextInputs {
                config_hash: other,
                ..c
            },
            ContextInputs {
                successor_hash: other,
                ..c
            },
            ContextInputs {
                recovery_epoch: 0,
                ..c
            },
            ContextInputs {
                migration_nonce: 0,
                ..c
            },
        ] {
            assert_ne!(context(&c), context(&changed));
        }
    }
}
