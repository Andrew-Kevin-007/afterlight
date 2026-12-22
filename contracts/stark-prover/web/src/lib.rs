//! The prover as one Wasm module without imports: it can reach nothing but its own memory.
//!
//! The caller writes `seed (32) | context (32) | entropy (64)` at [`input`], calls [`prove`]
//! and reads that many bytes at [`output`]. The input is wiped before the proof starts, but the
//! prover leaves copies of the witness on its heap: use an instance for one proof and drop it.
#![cfg(target_arch = "wasm32")]
#![no_std]
extern crate alloc;

use alloc::vec::Vec;
use ed25519_pokos::{CONTEXT_LEN, ED25519_SEED_LEN, gen_pokos, serialize_proof};
use getrandom::Error;
use spin::Mutex;
use zeroize::{Zeroize, Zeroizing};

/// Two 32-byte seeds: one blinds the Merkle leaves, one the committed columns.
const ENTROPY_LEN: usize = 64;

#[global_allocator]
static HEAP: dlmalloc::GlobalDlmalloc = dlmalloc::GlobalDlmalloc;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

static SECRETS: Mutex<[u8; ED25519_SEED_LEN + CONTEXT_LEN + ENTROPY_LEN]> =
    Mutex::new([0; ED25519_SEED_LEN + CONTEXT_LEN + ENTROPY_LEN]);
static ENTROPY: Mutex<Vec<u8>> = Mutex::new(Vec::new());
static PROOF: Mutex<Vec<u8>> = Mutex::new(Vec::new());

/// Where the caller writes the input.
#[unsafe(no_mangle)]
extern "C" fn input() -> *mut u8 {
    SECRETS.lock().as_mut_ptr()
}

/// Proves and returns the length of the envelope. Traps instead of returning a bad one.
#[unsafe(no_mangle)]
extern "C" fn prove() -> usize {
    let secrets = {
        let mut input = SECRETS.lock();
        let copy = Zeroizing::new(*input);
        input.zeroize();
        copy
    };
    let (seed, rest) = secrets.split_first_chunk().expect("the seed comes first");
    let (context, entropy) = rest.split_first_chunk().expect("then the context");
    // Whoever knows the blinding can strip it and read the seed out of the proof.
    assert!(entropy.iter().any(|&byte| byte != 0), "no entropy");
    *ENTROPY.lock() = entropy.to_vec();
    let envelope = serialize_proof(&gen_pokos(seed, *context).expect("an honest run succeeds"));
    let mut proof = PROOF.lock();
    *proof = envelope;
    proof.len()
}

/// The envelope of the last [`prove`].
#[unsafe(no_mangle)]
extern "C" fn output() -> *const u8 {
    PROOF.lock().as_ptr()
}

/// The random source of the prover: hands out every byte the caller gave once, then fails.
///
/// # Safety
///
/// `dest` must be valid for writes of `len` bytes; `getrandom` guarantees it.
#[unsafe(no_mangle)]
unsafe extern "Rust" fn __getrandom_v03_custom(dest: *mut u8, len: usize) -> Result<(), Error> {
    let mut entropy = ENTROPY.lock();
    let Some(rest) = entropy.len().checked_sub(len) else {
        return Err(Error::new_custom(1));
    };
    // SAFETY: the caller's promise above, and the range is inside the vector.
    unsafe { dest.copy_from_nonoverlapping(entropy[rest..].as_ptr(), len) };
    entropy[rest..].zeroize();
    entropy.truncate(rest);
    Ok(())
}
