//! Writes `periodic.bin` and one real proof made with the pinned prover.
//! Usage: g1_fixtures <periodic.bin> <proof_dir> [tables-only]
//! The seed is RFC 8032 TEST 1, a published vector, so the proof reveals nothing.
use ed25519_pokos::{export_periodic_columns, gen_pokos, public_key, serialize_proof, verify_pokos};

fn main() {
    let tables = std::env::args().nth(1).expect("periodic.bin path");
    let out = std::path::PathBuf::from(std::env::args().nth(2).expect("proof directory"));
    std::fs::write(tables, export_periodic_columns()).unwrap();
    if std::env::args().nth(3).as_deref() == Some("tables-only") {
        return;
    }
    let seed: [u8; 32] = [
        0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c, 0xc4,
        0x44, 0x49, 0xc5, 0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae, 0x7f, 0x60,
    ];
    let context = [3u8; 32];
    let start = std::time::Instant::now();
    let proof = gen_pokos(&seed, context).unwrap();
    println!("proved in {:?}", start.elapsed());
    let start = std::time::Instant::now();
    verify_pokos(&proof, &public_key(&seed), &context).unwrap();
    println!("native verify in {:?}", start.elapsed());
    let bytes = serialize_proof(&proof);
    println!("proof {} bytes", bytes.len());
    std::fs::write(out.join("pokos-proof"), bytes).unwrap();
    std::fs::write(out.join("pokos-context"), context).unwrap();
}
