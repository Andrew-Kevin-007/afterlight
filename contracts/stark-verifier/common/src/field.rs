//! The byte form of field elements that cross a contract boundary.
//!
//! A base-field element is its canonical `u32`, little-endian. An extension-field element is
//! its four coefficients in that form. A value that is not canonical has no encoding, so every
//! element has exactly one.
use alloc::vec::Vec;

use p3_field::integers::QuotientMap;
use p3_field::{BasedVectorSpace, PrimeCharacteristicRing, PrimeField32};

use crate::config::{Challenge, Val};

/// Bytes of a base-field element.
pub const VAL_BYTES: usize = 4;
/// Bytes of an extension-field element.
pub const CHALLENGE_BYTES: usize = 4 * VAL_BYTES;
const _: () = assert!(
    CHALLENGE_BYTES == 16,
    "the contract interfaces spell the size as 16"
);

/// A base-field element from its canonical little-endian bytes.
pub fn decode_val(bytes: [u8; VAL_BYTES]) -> Option<Val> {
    Val::from_canonical_checked(u32::from_le_bytes(bytes))
}

/// An extension-field element from its canonical bytes.
pub fn decode_challenge(bytes: &[u8; CHALLENGE_BYTES]) -> Option<Challenge> {
    let mut coefficients = [Val::ZERO; 4];
    for (coefficient, chunk) in coefficients.iter_mut().zip(bytes.chunks_exact(VAL_BYTES)) {
        *coefficient = decode_val(chunk.try_into().ok()?)?;
    }
    Challenge::from_basis_coefficients_slice(&coefficients)
}

/// The canonical bytes of an extension-field element.
pub fn encode_challenge(value: &Challenge) -> [u8; CHALLENGE_BYTES] {
    let mut bytes = [0; CHALLENGE_BYTES];
    let coefficients: &[Val] = value.as_basis_coefficients_slice();
    for (chunk, coefficient) in bytes.chunks_exact_mut(VAL_BYTES).zip(coefficients) {
        chunk.copy_from_slice(&coefficient.as_canonical_u32().to_le_bytes());
    }
    bytes
}

/// A whole number of canonical extension-field elements, or `None` if `bytes` is not one.
pub fn decode_challenges(bytes: &[u8]) -> Option<Vec<Challenge>> {
    let (chunks, rest) = bytes.as_chunks::<CHALLENGE_BYTES>();
    if !rest.is_empty() {
        return None;
    }
    chunks.iter().map(decode_challenge).collect()
}

/// A whole number of canonical base-field elements, or `None` if `bytes` is not one.
pub fn decode_vals(bytes: &[u8]) -> Option<Vec<Val>> {
    let (chunks, rest) = bytes.as_chunks::<VAL_BYTES>();
    if !rest.is_empty() {
        return None;
    }
    chunks.iter().map(|chunk| decode_val(*chunk)).collect()
}

/// Appends the canonical bytes of `values`.
pub fn encode_challenges_into(out: &mut Vec<u8>, values: &[Challenge]) {
    for value in values {
        out.extend_from_slice(&encode_challenge(value));
    }
}

/// Appends the canonical bytes of `values`.
pub fn encode_vals_into(out: &mut Vec<u8>, values: &[Val]) {
    for value in values {
        out.extend_from_slice(&value.as_canonical_u32().to_le_bytes());
    }
}
