# Design review, 2026-12-16

> Historical, December 2026. It describes an earlier design. See the [README](../../README.md) and the [security review](../security-review.md) for the current state.

A read-only adversarial pass over the design before the day-1 gates. **Nothing here has changed the design.** Fixes are applied only after Kevin approves them, with gate evidence where a gate can measure it.

## Design flaws (each survived a second, refuting reviewer)

### Freeze transaction has no trigger precondition
- **Severity:** critical. **Verdict:** holds.
- **Proposed fix:** Bake extraSigners=[SIGNED_PAYLOAD(P, SHA-256("LIFEBOAT/FREEZE-TRIGGER/v1" || network_id || lb_status_contract_id))] into F before hashing; adding the contract ID separates production from drill registries even if P derivation changes. lb-status.claim requires a valid ed25519 signature by P over that 32-byte payload (in addition to the claimant-bound claim signature), stores it, and emits it in an event; the keeper attaches it as a DecoratedSignature (hint = last4(P) XOR last4(payload)). The keeper template check must also require this precondition. GATE 2 must add, with tx hashes: (a) submit F with no trigger signature: it is rejected at submission with tx_bad_auth and is not included in a ledger; T's sequence is unchanged; PRE_AUTH(F) is still on G and on T; (b) submit F with the trigger signature: it succeeds with the pre-auth signer and no other signature, and no tx_bad_auth_extra; (c) the same with F wrapped in a fee-bump by K; (d) the Soroban ed25519_verify of the same (P, payload, sig) is accepted by lb-status, so the contract and stellar-core agree; (e) CAP-28 variant: an F that carries a valid trigger but fails on purpose still burns the signer.

### Forged contest at the last ledger of W is accepted unchallenged, and a pre-break proven enrollment has no challenge window
- **Severity:** critical. **Verdict:** holds.
- **Proposed fix:** As proposed. W only gates when a contest may be submitted. Each proof-backed claim, including enroll_with_proof, gets its own window W_c counted from its submission ledger, and stays in a ProofPending state that blocks nothing until it is accepted. finalize(G) requires no pending or challenged claim. Add a state-machine test with a contest at break+W-1.

### Optimistic default-accept adds a liveness attack and removes no trust, because the committee is trusted anyway
- **Severity:** high. **Verdict:** holds.
- **Proposed fix:** Accept a claim only with a domain-bound k-of-n 'valid' attestation before an expiry, and treat no verdict as not accepted, with the right to resubmit. Drill Act II step 7 becomes 'committee withholds or attests invalid; claim rejected'. Drop bonds and slashing (scope). State in the README that committee liveness is a recovery-liveness assumption.

### Committee verdict and claim statement are not domain-bound, and context is read from live state
- **Severity:** medium. **Verdict:** partly.
- **Proposed fix:** The contract computes the 6.6 context from its own state at submission and stores statement_hash. The committee signs H('LIFEBOAT/VERDICT/v1' || network_id || contract_id || claim_id || statement_hash || proof_hash || verdict || expiry_ledger). Never accept a context supplied by the claimant. Generate fresh committee keys per drill run anyway. Add a replay test across two instances.

### A classical enrollment can reach Final, so a Shor attacker beats an owner who misses W; owner retries self-freeze
- **Severity:** high. **Verdict:** holds.
- **Proposed fix:** Only a proof-backed entry can become Final. A classical entry is a preference that any later valid seed proof overrides, with no deadline. A conflict means two accepted proofs with the same commit_of_seed and different successor_policy_hash within one nonce. A resubmit with the same successor is idempotent. Gate 3: record whether proofs are deterministic.

### The drill's attacker is scripted to be irrational exactly where the headline feature would fail
- **Severity:** medium. **Verdict:** holds.
- **Proposed fix:** Use a separate enrolled but unarmed account E for the silent re-enrollment and the contest. Keep C as the freeze target for a non-silent attacker, and print the attacker policy. Add one labelled step showing that a pre-alarm strip of PRE_AUTH(F) defeats the freeze. Optionally have a third-party white-hat claim the canary.

### protocol-sim 'recovers' D's 1,000 LUSD from a pre-drain snapshot after D was drained on-chain
- **Severity:** high. **Verdict:** holds.
- **Proposed fix:** Run protocol-sim on two labelled checkpoints: [ACTUAL POST-ATTACK], where D is recovered at the same address with a balance of 0, and [COUNTERFACTUAL: RETIREMENT BEFORE ATTACK], built from the Act I snapshot. For C, fetch the Final record and the proof bytes from the on-chain contest transaction and feed them to apply_recovery. Reword the closing line for the actual case.

### Commit-reveal is allowed when Elliptic is Broken, but Broken is not retired: the reveal hands out G and poisons PoKoS
- **Severity:** high. **Verdict:** holds.
- **Proposed fix:** Gate the reveal on protocol retirement, which never occurs on testnet. In practice that means removing commit-reveal from the drill and evidence run and keeping it only in lb-protocol-ref. If it stays on-chain: require G frozen, mark G 'seed burned', and reject all later PoKoS claims for that key. It is a should-tier item, so cutting it is cheap.

### The freeze leaves hashX and foreign pre-auth signers in place, and the keeper submits envelopes without checking them
- **Severity:** medium. **Verdict:** partly.
- **Proposed fix:** F removes every signer present at arming except its own pre-auth signer, which is auto-removed. The keeper submits only envelopes that decode to the canonical freeze template (source T, SetOptions-only operations with source G, master weight 0, removals equal to G's live set, the trigger extraSigner). The SDK and keeper raise an alarm on unknown hashX or pre-auth signers. apply_recovery removes all non-successor signers.

### An immutable status registry with only an Ed25519 canary can never mark Lattice or Hash broken
- **Severity:** medium. **Verdict:** holds.
- **Proposed fix:** Fix the canary set per family in the constructor and add the cheap trustless SHA-256 collision canary (two distinct inputs, equal digest). Otherwise narrow G1 and the README to 'detects elliptic breaks'. Let an account repoint lb-status under class R with delay, so it can adopt a v2 registry.

### Operation classes fail open on unknown contexts, and the evacuation destination can be a broken account
- **Severity:** medium. **Verdict:** holds.
- **Proposed fix:** Default-deny: an unknown context counts as B, and approve counts as B. L is per allow-listed asset. At setup, require the E destination to be an lb-account (a contract address whose policy reads the same lb-status), and reject G-addresses. Add proptests for unknown contexts.

### Reimbursement authorization works on its own, so the relayer can collect max_fee without relaying
- **Severity:** medium. **Verdict:** partly.
- **Proposed fix:** Make lb-relay (or lb-account) the root: relay(target_call, fee) invokes the target and pays an agreed fixed fee no greater than the cap, atomically, under one authorization tree, so the payment happens only if the call does. Classify a reimbursement bundled with an E call as E. It is a should-tier item.

### Evidence run instances expire or vanish before judging, and the Wasm hash check fails across operating systems
- **Severity:** low. **Verdict:** holds.
- **Proposed fix:** At the end of the evidence run, extend the instance and key TTLs to the 6-month maximum. Commit the run's envelopes and result metadata to out/. State that each judge's own run is the primary proof. Build contracts/dist only in Linux CI with a pinned toolchain, --locked and --remap-path-prefix (or the SEP-55 workflow), and have dev machines check against those hashes.

## Platform claims that are wrong or unverified

Checked against primary sources; none of this was run on testnet.

- **wrong:** Priority 2: an OpenZeppelin v0.8 external signer can hold an ML-DSA public key (design 6.2: keys 'fit in one 64 KiB entry')
  - ML-DSA verifier design must use key_data = SHA-256(pk) and pass pk in sig_data (check the hash, then call the host function), or keep a pk registry in the verifier. canonicalize_key works on the hash. Gate 1f should test this; transaction size grows by about 2 KB per ML-DSA-65 signer in the first option.
  - Source: https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/smart_account/mod.rs
- **wrong:** Priority 2/6: stellar-accounts v0.8.x works with soroban-sdk 30.0.0
  - Either pin OZ to a git rev of main (SDK 30, unreleased), or build account and policy on 0.8.0/SDK 28 with the ML-DSA verifier as a separate SDK 30 crate. My inference: SDK 28 testutils could not execute the ML-DSA verifier wasm in one integration test. Decide in gate 1f; OZ types in an SDK 30 crate will not unify with 0.8.0.
  - Source: https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/Cargo.toml ; https://github.com/OpenZeppelin/stellar-contracts/blob/main/Cargo.toml
- **unverified:** Priority 2: the policy can read lb-status during authorization, cheaply
  - Keep gate 1f's measurement; budget footprint entries for the status instance.
  - Source: https://github.com/OpenZeppelin/stellar-contracts/blob/v0.8.0/packages/accounts/src/policies/mod.rs
- **wrong:** Drill uses log blowup 9 (about 2.9 GB) 'if the crate lets callers choose' (6.6, gate 3)
  - Gate 3 'under 3 GB' cannot be met without forking (LOG_BLOWUP=9, NUM_QUERIES=10). A judge's 8 GB machine may fail the drill. Decide now: vendored fork with credit, or state a RAM requirement. Close applications on this machine (about 5 GB free on 16 Dec).
  - Source: https://github.com/solana-program/ed25519-pokos-program/blob/b86c9a2c86524e8c0c9f8e23f3acafb2061ac20b/air/src/settings.rs
- **wrong:** Gate 1d: the ed25519-pokos verify path can be tried directly for wasm32v1-none using its no_std Makefile targets
  - R1 means porting the verifier. Skip or cap 1d and plan on R3.
  - Source: https://github.com/solana-program/ed25519-pokos-program/blob/b86c9a2c86524e8c0c9f8e23f3acafb2061ac20b/README.md
- **wrong:** 6.6 R3: anyone can fetch the proof bytes by transaction hash
  - Via RPC this holds only for about a week; judging may be later. The keeper should save proofs when seen, and evidence should commit the proof bytes or name a longer-history source. Check W is well inside retention.
  - Source: https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction ; https://developers.stellar.org/docs/networks
- **unverified:** the DoraHacks rules page could not be fetched again. The reading in `facts-and-sources.md` stands; re-read it in a browser before the freeze.

## Proposed additions (not adopted; each needs Kevin's yes)

- Proven successor gets the regulated asset back, on testnet
- Issuer circuit breaker
- Try to fire it, and lifeboat audit
