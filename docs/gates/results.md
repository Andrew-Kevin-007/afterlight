# Gate results (16 Dec 2026)

Machine: Windows 11, i7-12650H (16 threads), 16 GB RAM. Rust 1.100.1 (`x86_64-pc-windows-gnu`, `wasm32v1-none`), soroban-sdk 30.0.0, Stellar CLI 30.0.1, JS SDK 17.4.0. All network evidence is from testnet.

Step 0 used the portable MinGW toolchain instead of the MSVC build tools (Kevin, 16 Dec). soroban-sdk test builds need `--exclude-all-symbols` there (`.cargo/config.toml`).

## Measurements

| Gate | Measurement | Value | Limit | Verdict | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1a | ML-DSA-44 verify | 2,005,211 CPU, 1.18 MB | < 50 M CPU | pass | tx `cc0efa923608f9b2a84def324b06e159f0b5d277411fbc7fbe737887008d62a5` |
| 1a | ML-DSA-65 verify | 3,023,650 CPU, 1.21 MB | < 50 M CPU | pass | tx `21ff66a847f2444adcd4bff1fd43752483e48e21b496673f43e3c2422e1fc3f3` |
| 1a | ML-DSA-87 verify | 4,682,290 CPU, 1.25 MB | < 50 M CPU | pass | tx `dbb5ee624c46292f13039cdbcbb83ce3f8857bdff91f522bdab0faf103240d6b` |
| 1a | 3 ML-DSA-65 verifies (committee) | 8,490,956 CPU, 16,264 B tx | 400 M | pass | tx `41ad7ce13bc553f24e11aa594c2291cb5077bd65ecbc977223dfc1862269078a` |
| 1a | Signatures from `fips204` 0.5.1 and `ml-dsa` 0.1.3 | both accepted; changed context or message refused | accepted | pass | `g1-harness` tests |
| 1b | Seed check (SHA-512, clamp, scalar multiplication) | 24,249,945 CPU; Wasm 21,834 B | < 100 M, 128 KiB | pass | tx `ed928fa82d68aa240e7a04c9cc5fecef435f900e1883e4204619101d04822a61` |
| 1c | SLH-DSA-SHA2-128s verify | 125,171,734 CPU (121-136 M over 8 messages); Wasm 18,457 B | < 200 M | pass | tx `27ac51e35ae01c8300a06da3cdf78a61b13d95cd821bf3046057687eb370bb67` |
| 1c | LMS h=10, w=4 / w=8 | 9.0 M / 56.8 M CPU (7-9 M / 44-63 M over 8 signatures) | < 200 M | pass | tx `e41281f414d732bbf80526fdc20d7d8c501a4dfbed4039f0a4f650d47515b52c`, `f297f9edbb75ab9dd10687ec6ae0b293a98b9b541e89858aa5958db061712c61` |
| 1d | PoKoS verifier in Wasm, size | 363,541 B (232,599 B at opt-level z) | 131,072 B | **fail** | `pokos-r1/port.sh` |
| 1d | PoKoS verifier in Wasm, cost | 10,656,040,471 CPU, 22.7 MB (z build traps: StackOverflow) | 400 M | **fail** (26x) | `pokos-r1/measure.rs`, real proof |
| 1e | ~69 KB proof as an argument | 71,052 B tx; 6,589,945 CPU; 207,408 stroops | 132,096 B | pass | tx `775b0bd7b0ba6f0fe40c92b5ab366098848ec8780b327b6e9b8bb3aa798b8889` |
| 1f | OpenZeppelin policy sees signers and reads a status contract | yes; `__check_auth` with both families 5,729,619 CPU | 400 M | pass | `oz-policy` `g1f-harness` test |
| 1g | Testnet limits | unchanged from design section 3 | - | pass | `stellar network settings --network testnet` |
| 2.1-4 | Arm: trigger account T, pre-auth signer on T and G | works | - | pass | `c90f8c3aebde7232cbf9be89356e89cf0a118a4ad8192a2cf6c4752a07c3917a`, `41caefa2521c8937b10ac0f5172a280711cf0c4420d38841ac657ac0724dda01` |
| 2.5 | Everyday payment from G after arming | does not affect F | - | pass | `22a6a4a76c69766b32c795f217e4f55699de18d9ce1b5f6820ca30d5ea43ee35` |
| 2.6 | Submit F with no signatures | succeeds; master weight 0, other signer removed, trustline and balances intact, pre-auth gone | - | pass | `90978cbb16bda6ef773a10e662e1c4984a248f624eeed10bed025ce1d1cbf7d8` |
| 2.7 | Payment signed with the old key | `tx_bad_auth` | - | pass | `934c43bdc44d685935629ad80198153934a3e9fa287dca7772d08ae33479b435` (rejected) |
| 2.8 | F inside a fee-bump paid by K | succeeds | - | pass | `51d12bc19938d6af48b0a2eccf52a5cac49e611feeaa2da6d1db6235a5c0b1ed` |
| 2.9 | F that fails on purpose (CAP-28) | pre-auth signer removed from G and T anyway | - | pass | `f822b7e3a23cbe382e4c2801985ffe9c71a4a4c3e223c5e24af4ed34747f90ab` |
| 2+0 | **F as designed, submitted by a stranger while nothing is broken** | **succeeds: the account is locked** | must be refused | **design flaw** | `f11ef8ea95848a7b83df82e03c67b64014c459cb4fe21a9e6fef80ca3aa6fc4c` |
| 2+a | F with a trigger condition, no trigger signature (also: wrong key, other registry) | `tx_bad_auth`, not in any ledger, signer intact | refused | pass | `2566aeafe094de30ad9107c435236d63555f617c0a22f2e88b4b750ffe900939` (rejected) |
| 2+b | Same F with only the trigger signature | succeeds | - | pass | `2566aeafe094de30ad9107c435236d63555f617c0a22f2e88b4b750ffe900939` |
| 2+c | Same, fee-bumped | refused without the signature, succeeds with it | - | pass | `0a330fde8f5111fdea247f761cd7ce4a2667fe7410e6bf16c8ab1c35032651ca` |
| 2+d | Soroban `ed25519_verify` accepts the same key, payload and signature | accepted; tampered signature refused; 1,071,154 CPU | - | pass | `0868525ee07e39abee66b215718db2418c67b6bf7113f89ff3ad9e633fcd230c` |
| 2+e | Triggered F that fails on purpose | signer still burns | - | pass | `4b7c4a8f4b60810e3f1dd858f947fb7c31fd6ff12c0f1e099575dfdaea4504be` |
| 3 | Proof for a testnet keypair verifies; `S...` seed matches the `G...` key in dalek and PoKoS | yes | - | pass | `gate3-pokos stellar <G>` |
| 3 | Wrong context, wrong key, rewritten envelope; 400 one-bit tampers | all refused; 0 accepted, 0 panics | - | pass | `gate3-pokos checks` |
| 3 | Proving time / peak memory (log blowup 10) | 5.9-6.2 s / 5.11 GiB (3 runs) | < 6 GiB | pass | `measure.ps1` |
| 3 | Proof size / verification | 65-66 KB / 95-101 ms (one 131 ms outlier) | - | measured | `gate3-pokos verify` |
| 3 | Log blowup 9 | not selectable: `ProofSettings` is private | < 3 GiB | **n/a** | build with `--features probe-settings` |
| 3 | Two proofs of one statement | different bytes (proofs are randomised) | - | measured | `gate3-pokos checks` |

## Decisions

- **Hash family:** SLH-DSA-SHA2-128s.
- **PoKoS route:** R3 (optimistic, committee). R1 fails on size and cost. R2 would need about 27 transactions of compute, so it is not planned.
- **`lb-account` shape:** OpenZeppelin plug-in; the custom-account fallback is not needed.
  - Pin `stellar-accounts` to main revision `a3725b841f2209cb686e7597258b71e852c928f1` (unreleased): the v0.8.0 tag pins soroban-sdk 28, which has no ML-DSA host functions.
  - External signer keys are capped at 256 bytes, so an ML-DSA signer stores SHA-256(public key) and the public key travels with the signature.
  - The caller picks the context rule, so every rule on the account must carry the family policy.
- **Freeze mechanics (6.4):** the mechanics work as designed. **The design is unsafe as written** (row 2+0). The measured fix is CAP-21 `extraSigners` = a CAP-40 signed-payload signer of the canary key over SHA-256("LIFEBOAT/FREEZE-TRIGGER/v1" || network_id || status_contract_id). Applied afterwards in design section 6.4, `contracts/recovery` and `crates/lb-chain`; rows 2+a to 2+e are the evidence.
- **PoKoS settings:** log blowup 10 (fixed); pinned revision `b86c9a2c86524e8c0c9f8e23f3acafb2061ac20b`. A machine running `prove` needs about 8 GB of RAM; the README must say so.
- **CAP-72 prototype search:** pull requests in `stellar-core`, `rs-soroban-env` and `stellar-xdr` for "CAP-72", "CAP-0072", "contract signers for G-accounts" and "delegated signer account", and their branch names. No prototype found by these searches; forks and other repositories were not checked.

## How these were checked

The cost tests, the recorded network metrics, every freeze transaction hash (`verify.mjs`), the proof checks and the policy test were run again after the spikes were written, with matching results.
