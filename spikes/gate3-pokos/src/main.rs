//! Day-1 gate 3 spike: PoKoS proving, verification, rejection and Stellar keys.
//!
//! Throwaway code; never imported by product code. It prints public values only: the seed
//! of the `stellar` command arrives on stdin and is never written anywhere.

use std::error::Error;
use std::io::Read;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::thread;
use std::time::{Duration, Instant};

use ed25519_dalek::SigningKey;
use ed25519_pokos::{
    Context, PublicKeyBytes, Seed, SeedChainProofEnvelope, VerifyError, commit_of_seed,
    deserialize_proof, gen_pokos, public_key, serialize_proof, verify_pokos,
};
use ed25519_pokos_air::settings;
use sha2::{Digest, Sha256, Sha512};
use stellar_strkey::ed25519::{PrivateKey, PublicKey};
use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows_sys::Win32::System::Threading::GetCurrentProcess;
use zeroize::Zeroizing;

// Neither path resolves from outside the crate, so this feature cannot compile.
#[cfg(feature = "probe-settings")]
use ed25519_pokos::{ProofSettings as _, stark::ProofSettings as _};

/// Serialized layout: magic 8, commit 64, key 32, context 32, proof length 8.
const HEADER_LEN: usize = 8 + 64 + 32 + 32 + 8;
/// Single-bit flips spread over the proof body, on top of every header byte.
const BODY_FLIPS: usize = 256;
const VERIFY_RUNS: usize = 20;

type Outcome = Result<(), Box<dyn Error>>;

fn main() -> Outcome {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["prove", out] => prove(out),
        ["verify", file] => verify_file(file),
        ["checks"] => checks(),
        ["stellar", account] => stellar(account),
        _ => Err("usage: gate3-pokos prove <out> | verify <file> | checks | stellar <G...>".into()),
    }
}

/// A public, reproducible test vector, derived so that no key bytes sit in the source.
fn test_bytes(label: &str) -> [u8; 32] {
    Sha256::digest(format!("lifeboat/gate3/{label}")).into()
}

/// Peak working set and peak commit of this process, in bytes.
fn peak_memory() -> (usize, usize) {
    // SAFETY: the struct is plain integers, for which all-zero is a valid value, and the
    // call writes at most `size` bytes into it for the current-process pseudo handle.
    unsafe {
        let mut counters: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
        let size = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        let ok = GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size);
        assert!(
            ok != 0,
            "GetProcessMemoryInfo: {}",
            std::io::Error::last_os_error()
        );
        (counters.PeakWorkingSetSize, counters.PeakPagefileUsage)
    }
}

fn print_peak_memory() {
    let (working_set, commit) = peak_memory();
    let gib = |bytes: usize| bytes as f64 / f64::from(1_u32 << 30);
    println!(
        "peak_working_set_bytes: {working_set} ({:.3} GiB)",
        gib(working_set)
    );
    println!("peak_commit_bytes: {commit} ({:.3} GiB)", gib(commit));
}

fn millis(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1e3
}

/// Proves once in a fresh process, so the peak memory belongs to one proof.
fn prove(out: &str) -> Outcome {
    let (seed, context) = (test_bytes("test-seed"), test_bytes("context"));
    println!(
        "log_blowup: {}, num_queries: {}, threads: {}",
        settings::LOG_BLOWUP,
        settings::NUM_QUERIES,
        thread::available_parallelism()?
    );

    let start = Instant::now();
    let proof = gen_pokos(&seed, context)?;
    println!("proving_ms: {:.0}", millis(start.elapsed()));
    print_peak_memory();

    let bytes = serialize_proof(&proof);
    println!(
        "serialized_bytes: {} (stark proof: {})",
        bytes.len(),
        proof.proof.len()
    );
    let start = Instant::now();
    verify_pokos(&deserialize_proof(&bytes)?, &public_key(&seed), &context)?;
    println!("deserialize_and_verify_ms: {:.1}", millis(start.elapsed()));
    std::fs::write(out, bytes)?;

    // Leaves an external sampler time to read the final peak before the process is gone.
    if let Ok(hold) = std::env::var("GATE3_HOLD_MS") {
        thread::sleep(Duration::from_millis(hold.parse()?));
    }
    Ok(())
}

/// Verifies a proof made by `prove`, in a process that never proved.
fn verify_file(file: &str) -> Outcome {
    let bytes = std::fs::read(file)?;
    let (key, context) = (public_key(&test_bytes("test-seed")), test_bytes("context"));
    let mut times = Vec::with_capacity(VERIFY_RUNS);
    for _ in 0..VERIFY_RUNS {
        let start = Instant::now();
        verify_pokos(&deserialize_proof(&bytes)?, &key, &context)?;
        times.push(start.elapsed());
    }
    times.sort_unstable();
    println!(
        "verify_ms over {VERIFY_RUNS} runs: min {:.1}, median {:.1}, max {:.1}",
        millis(times[0]),
        millis(times[VERIFY_RUNS / 2]),
        millis(times[VERIFY_RUNS - 1])
    );
    print_peak_memory();
    Ok(())
}

/// Counts failed expectations so that every result is printed before the exit code.
#[derive(Default)]
struct Checks {
    failed: usize,
}

impl Checks {
    fn expect(&mut self, name: &str, ok: bool) {
        println!("{} {name}", if ok { "PASS" } else { "FAIL" });
        self.failed += usize::from(!ok);
    }

    fn finish(self) -> Outcome {
        match self.failed {
            0 => Ok(()),
            n => Err(format!("{n} check(s) failed").into()),
        }
    }

    /// The accept and reject cases of the gate, for a proof that should be valid.
    fn statement(
        &mut self,
        proof: &SeedChainProofEnvelope,
        key: &PublicKeyBytes,
        context: &Context,
    ) -> Outcome {
        let other_key = public_key(&test_bytes("other-seed"));
        let other_context = test_bytes("other-context");

        let decoded = deserialize_proof(&serialize_proof(proof))?;
        self.expect(
            "valid proof verifies",
            verify_pokos(proof, key, context) == Ok(()),
        );
        self.expect("round trip preserves the envelope", decoded == *proof);
        self.expect(
            "verifies after serialize/deserialize",
            verify_pokos(&decoded, key, context) == Ok(()),
        );
        self.expect(
            "wrong context -> ContextMismatch",
            verify_pokos(proof, key, &other_context) == Err(VerifyError::ContextMismatch),
        );
        self.expect(
            "wrong key -> PublicKeyMismatch",
            verify_pokos(proof, &other_key, context) == Err(VerifyError::PublicKeyMismatch),
        );

        // The two errors above only compare envelope fields. A replayer would rewrite those
        // fields, so the STARK itself must reject the rewritten envelope.
        let mut forged = proof.clone();
        forged.statement.context = other_context;
        self.expect(
            "rewritten context -> InvalidProof",
            verify_pokos(&forged, key, &other_context) == Err(VerifyError::InvalidProof),
        );
        let mut forged = proof.clone();
        forged.statement.public_key = other_key;
        self.expect(
            "rewritten key -> InvalidProof",
            verify_pokos(&forged, &other_key, context) == Err(VerifyError::InvalidProof),
        );
        let mut forged = proof.clone();
        forged.statement.commit_of_seed[0] ^= 1;
        self.expect(
            "rewritten commit_of_seed -> InvalidProof",
            verify_pokos(&forged, key, context) == Err(VerifyError::InvalidProof),
        );
        Ok(())
    }
}

/// Rejections, determinism of two proofs of one statement, and a tamper sweep.
fn checks() -> Outcome {
    let (seed, context) = (test_bytes("test-seed"), test_bytes("context"));
    let key = public_key(&seed);
    let mut checks = Checks::default();

    let first = gen_pokos(&seed, context)?;
    let second = gen_pokos(&seed, context)?;
    checks.statement(&first, &key, &context)?;

    let (a, b) = (serialize_proof(&first), serialize_proof(&second));
    let differing = first
        .proof
        .iter()
        .zip(&second.proof)
        .filter(|(x, y)| x != y)
        .count();
    println!(
        "two proofs, one statement: lengths {} and {}",
        a.len(),
        b.len()
    );
    println!(
        "byte_identical: {}, differing proof bytes: {differing}",
        a == b
    );
    println!(
        "same statement and commit_of_seed: {}",
        first.statement == second.statement
    );
    checks.expect(
        "second proof verifies too",
        verify_pokos(&second, &key, &context) == Ok(()),
    );

    tamper_sweep(&mut checks, &a, &key, &context);
    checks.finish()
}

fn tamper_sweep(checks: &mut Checks, bytes: &[u8], key: &PublicKeyBytes, context: &Context) {
    let body = bytes.len() - HEADER_LEN;
    let positions =
        (0..HEADER_LEN).chain((0..BODY_FLIPS).map(|i| HEADER_LEN + i * body / BODY_FLIPS));
    let (mut undecodable, mut unverified, mut accepted, mut panics) = (0, 0, 0, 0);
    let mut tampered = bytes.to_vec();
    for position in positions {
        tampered[position] ^= 1;
        let result = catch_unwind(AssertUnwindSafe(|| {
            deserialize_proof(&tampered).map(|proof| verify_pokos(&proof, key, context).is_ok())
        }));
        match result {
            Ok(Err(_)) => undecodable += 1,
            Ok(Ok(false)) => unverified += 1,
            Ok(Ok(true)) => accepted += 1,
            Err(_) => panics += 1,
        }
        tampered[position] ^= 1;
    }
    println!(
        "tamper sweep: {} flips, {undecodable} rejected at decode, {unverified} at verify, \
         {accepted} accepted, {panics} panicked",
        undecodable + unverified + accepted + panics
    );
    checks.expect("no tampered proof accepted", accepted == 0);
    checks.expect("no tampered proof panics the verifier", panics == 0);
}

/// Proves for a Stellar keypair: the `S...` secret on stdin, its `G...` address as argument.
fn stellar(account: &str) -> Outcome {
    let mut input = Zeroizing::new(String::new());
    std::io::stdin().read_to_string(&mut input)?;
    let seed: Zeroizing<Seed> = Zeroizing::new(
        PrivateKey::from_string(input.trim())
            .map_err(|_| "stdin does not hold a Stellar secret strkey")?
            .0,
    );
    let key = PublicKey::from_string(account)?.0;
    let context = test_bytes("context");
    let mut checks = Checks::default();
    println!("account: {account}");

    checks.expect(
        "ed25519-dalek key from the seed == G address",
        SigningKey::from_bytes(&seed).verifying_key().to_bytes() == key,
    );
    checks.expect(
        "PoKoS public_key(seed) == G address",
        public_key(&seed) == key,
    );

    // commit_of_seed = SHA-512(label zero-padded to 32 bytes || seed), recomputed here.
    let mut label = [0_u8; 32];
    label[..24].copy_from_slice(b"ed25519-pokos/commit/v1\0");
    let expected: [u8; 64] = Sha512::new()
        .chain_update(label)
        .chain_update(*seed)
        .finalize()
        .into();
    checks.expect(
        "commit_of_seed(seed) == independent SHA-512",
        commit_of_seed(&seed) == expected,
    );

    let start = Instant::now();
    let proof = gen_pokos(&seed, context)?;
    println!("proving_ms: {:.0}", millis(start.elapsed()));
    print_peak_memory();
    println!("serialized_bytes: {}", serialize_proof(&proof).len());
    checks.expect(
        "envelope carries commit_of_seed",
        proof.statement.commit_of_seed == expected,
    );
    checks.statement(&proof, &key, &context)?;
    checks.finish()
}
