//! ML-DSA-65 behind the Verifier interface. OpenZeppelin caps signer keys at 256 bytes, so
//! the signer stores SHA-256(public key) and the public key travels with the signature.
#![no_std]
use soroban_sdk::{Bytes, BytesN, Env, Vec, contract, contractimpl};
use stellar_accounts::verifiers::Verifier;

const PK: u32 = 1952;
const SIG: u32 = 3309;

#[contract]
pub struct MlDsaVerifier;

#[contractimpl]
impl Verifier for MlDsaVerifier {
    type KeyData = BytesN<32>;
    type SigData = Bytes;

    /// `sig_data` is `public key || signature`.
    fn verify(e: &Env, hash: Bytes, key_data: BytesN<32>, sig_data: Bytes) -> bool {
        if sig_data.len() != PK + SIG {
            return false;
        }
        let pk: BytesN<1952> = sig_data.slice(0..PK).try_into().unwrap();
        if e.crypto().sha256(&pk.clone().into()).to_bytes() != key_data {
            return false;
        }
        let sig: BytesN<3309> = sig_data.slice(PK..).try_into().unwrap();
        let ctx = Bytes::from_slice(e, b"LIFEBOAT/AUTH/v1");
        e.crypto().ml_dsa_65_verify(&pk, &hash, &sig, &ctx);
        true
    }

    fn canonicalize_key(_e: &Env, key_data: BytesN<32>) -> Bytes {
        key_data.into()
    }

    fn batch_canonicalize_key(e: &Env, keys: Vec<BytesN<32>>) -> Vec<Bytes> {
        Vec::from_iter(e, keys.iter().map(Bytes::from))
    }
}
