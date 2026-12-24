# Lifeboat: post-quantum migration and recovery for every Stellar account

> **Superseded on 2026-12-16** by `docs/superpowers/specs/2026-12-16-lifeboat-design.md`. Kept as history; do not build from this file.

Idea brief for Stellar Hacks: Full Orbit (DoraHacks 2507). Drafted 2026-12-16 for Kevin's final idea check.

**In one line:** Lifeboat lets every Stellar account, including dormant ones, survive a quantum computer. It moves accounts onto keys from several independent families of mathematics, detects a break automatically, and recovers accounts using only hashes, which quantum computers do not break.

---

## 1. The problem

- Every classic Stellar account (`G...`) is an Ed25519 public key, and it is public by design: the address *is* the key. A large enough quantum computer running Shor's algorithm can compute the private signing number from it and sign anything for that account. Never having transacted does not protect an account.
- SDF's Quantum Preparedness Plan (update published December 2026):
  - **Stage 1, live:** Protocol 30 (CAP-87) lets smart-contract accounts verify ML-DSA signatures, at all three security levels.
  - **Stage 2, moved up to Q1 2027:** classic accounts can add a post-quantum signer without changing their address.
  - **Stage 3, timed to the threat:** retire Ed25519 for new transactions, plus "a recovery mechanism for accounts that do not migrate on time". This is still an open community discussion. SDF names "a zero-knowledge proof of ownership of the secret key" as one option.
- Three gaps remain open:
  1. **Dormant accounts.** Owners who do nothing before the threat arrives. No recovery design exists yet.
  2. **A single point of failure.** New lattice research lowered long-term confidence in the mathematics behind ML-DSA. SDF is adding hybrid signing and is open to hash-based SLH-DSA. Moving all trust from Ed25519 to ML-DSA only moves the single point of failure.
  3. **Hidden Ed25519 dependencies.** The outer transaction envelope that pays the fee is still signed with Ed25519, even for post-quantum smart accounts. Regulated assets whose issuer must authorize each holder cannot simply be moved to a new post-quantum address.

## 2. The key insight

- An Ed25519 secret key is a 32-byte **seed**. The signing number is derived by hashing the seed with SHA-512, and the address is that number multiplied by a fixed curve point (RFC 8032). A Stellar secret key (`S...`) is exactly that seed.
- Shor's algorithm recovers the signing number from the address. It cannot recover the seed: getting the seed back means inverting SHA-512, which a quantum computer only speeds up slightly (Grover).
- So once Ed25519 signatures stop being accepted, **knowing the seed proves ownership, and checking it needs only hashes.** That holds for every classic account, including dormant accounts whose public keys are fully exposed. Raw secp256k1 keys (as used by many Bitcoin and Ethereum accounts) have no such extra layer.
- Pairing-based zero-knowledge proofs (Groth16, or Noir/UltraHonk on the BN254 curve, which is what Soroban verifies today) are themselves broken by Shor's algorithm. A recovery that relies on them fails exactly when it is needed. An arXiv paper on Ethereum's post-quantum migration (2611.25663) rejects them for this reason. Lifeboat's recovery path uses hashes only.

## 3. How it works

### 3.1 Family-threshold account (Soroban smart account)
- Signers come from independent families of mathematics:
  - **Elliptic-curve:** Ed25519, P-256 passkeys. Shor's algorithm breaks all of them together, so they count as one family.
  - **Lattice:** ML-DSA-65 or ML-DSA-87, through the Protocol 30 host function.
  - **Hash-based:** SLH-DSA (stretch goal, see section 8).
- **Rule:** approve with 2 families, or with every family still standing if fewer than 2 remain. A break in any one family loses nothing.
- The account reads the canary switch (3.2) in its auth check. Once a family is reported broken, its signatures stop counting automatically, with no human action needed.
- Built on OpenZeppelin's Stellar smart-account contracts, following SDF's ML-DSA wallet example and Manatee Wallet's hybrid passkey pattern. Hardware signers such as EGEKEY can serve as the lattice-family signer.

### 3.2 Canary (break detector)
- An Ed25519 public key produced by hashing a public phrase onto the curve (RFC 9380), so provably nobody knows its private key. A bounty is locked behind it.
- Anyone who signs their own address with that key has proven Ed25519 is broken. They receive the bounty, and the contract flips the "elliptic family broken" switch. Signing their own address means nobody can copy the claim out of the mempool.
- **Limitation:** it catches a public break (researchers, bounty hunters), not a silent attacker who never claims.
- **Stretch goal:** a lattice canary using a random ML-DSA public key with no known secret. Whether forging against such a key is as hard as the underlying lattice problem still needs verifying.

### 3.3 Successor registry (Stage 2, usable today)
- While Ed25519 is still safe, a classic account signs a binding to the hash of its future post-quantum keys.
- Wallets and contracts can honor the binding now. It is also the record of intent that a protocol-level recovery could rely on later.

### 3.4 Recovery (a Stage 3 rehearsal built from hash-based proofs)
1. **Commit:** post `hash(seed ‖ new public keys ‖ salt)`. It reveals nothing.
2. **Wait** a fixed number of ledgers.
3. **Reveal:** the contract recomputes the address from the seed (SHA-512 plus one Ed25519 point multiplication) and checks the commitment. The earliest valid commitment wins, and the new signers are installed.
- An attacker who copies the revealed seed is too late, because any commitment they make is newer.
- Revealing the seed is only safe once Ed25519 is no longer accepted for that account. Lifeboat enforces this through the switch.
- **Caveats:**
  - A seed reused on another Ed25519 blockchain would be exposed there.
  - A key stored only as the expanded signing number, with no seed, cannot use this route.
- **Optional convenience path for lost passkeys, without hash-based proofs:** Aha's ZK verifier, if its licence allows, clearly labelled as such.

### 3.5 Fee relay
- A relayer pays the network fee and the account repays it inside the contract, so the user's funds never depend on an Ed25519 key the user holds.
- The relayer still signs the envelope with Ed25519 until the protocol changes. That is the relayer's risk, not the user's.

### 3.6 Evacuation engine (off-chain planner and executor)
- Reads an account's full state: XLM, trustlines, open offers, claimable balances, liquidity-pool shares, sponsorships and Blend positions. It builds the shortest migration plan, simulates it, then executes it.
- Reads each asset's issuer flags on-chain. Issuer-authorized assets, which are typical for regulated tokenized funds, cannot move to a new address without the issuer, so they go through the successor registry instead of being moved.

### 3.7 Readiness explorer
- **Per address:** exposure, value at risk, dormant or active, registered or not, and the exact plan.
- **Network-wide:** the value with no post-quantum path, and the value sitting in dormant accounts (the Stage 3 problem in numbers).
- **Data source:** Stellar's public BigQuery dataset (Hubble). Access still to be confirmed.

### 3.8 Q-Day drill (the demo: one command on testnet)
1. An attacker process receives only the signing number of an ordinary test account, which is exactly what Shor's algorithm would give, and drains it. This is a real transaction.
2. A drill canary flips the switch. In drill mode the canary's key is one we hand to the attacker to simulate the break. The production canary uses a hash-derived key nobody holds.
3. The attacker tries a Lifeboat account and is rejected: elliptic signatures no longer count, and it holds no other family.
4. The attacker tries recovery and fails, because it has no seed.
5. The owner recovers with commit, wait and reveal, installs post-quantum signers, and moves the funds.
- Every step prints a transaction hash that judges can open on stellar.expert.

## 4. Who uses it
- **Wallets** (Varial, Lobstr, Manatee and others): one SDK call to register successors, show readiness and offer recovery.
- **Institutions and RWA holders** (over $3B in tokenized real-world assets on Stellar by mid-2026, per RedStone): issuer-controlled assets need same-address paths, and the evacuation engine knows which assets can move.
- **Every account holder:** a readiness check and a one-click plan.
- **SDF and the community:** data on dormant value, and a working reference for the Stage 3 recovery discussion.

## 5. What exists already, and what is ours

| Existing work | What it does | How Lifeboat relates |
|---|---|---|
| Manatee Wallet | ML-DSA passkeys, P-256 plus ML-DSA-87 hybrid | We follow the pattern and add family policy, auto-switch, recovery and migration |
| EGEKEY | Hardware wallet signing ML-DSA on testnet | Complementary: a lattice-family signer |
| Perch `perch-mldsa-verifier` | ML-DSA verifier library using the host function | Building block |
| SDF ML-DSA smart wallet example | Reference account | Building block |
| Aha ZK recovery proposal (May 2026) | Recovery for lost passkeys on smart accounts, pairing-based (BN254) | Ours uses hash-based proofs and covers classic and dormant accounts |
| DeFiLlama quantum readiness | Chain-level scorecard | Ours works at account level |

Nothing I found publicly covers the canary auto-switch, the family-threshold policy, hash-only recovery for classic accounts, RWA-aware migration, account-level readiness, or a live drill. What I checked: SDF and Build on Stellar posts on X, X searches, and web searches. The 214 DoraHacks submissions are private, so not everything could be checked.

## 6. Fit to the judging rubric
- **Working product (30):** runs end to end on testnet from one command, prints transaction hashes, and the README states plainly what is simulated: the drill canary's key, and that "Ed25519 off" is enforced inside our contracts, not network-wide.
- **Innovation (25):** a working answer to SDF's own open Stage 3 question that survives a quantum attacker, plus automatic crypto-agility.
- **Market fit (25):** every classic account, the institutions SDF is courting, and SDF's design process itself.
- **Code quality (20):** Rust contracts tested against the RFC 8032 test vectors, property tests for the policy logic, fuzzing of the recovery state machine, and CI.

## 7. Risks
1. **CPU budget:** the seed check (SHA-512 plus one point multiplication in WebAssembly) and SLH-DSA verification must fit Soroban's per-transaction CPU limit and the contract size cap. The docs mention 64 KB; the current values are unconfirmed. A day-1 spike measures both.
2. **Protocol overlap:** Stage 2 will arrive natively, so Lifeboat positions as the bridge and reference. Dormant-account recovery, canaries and RWA-aware migration are not on SDF's built list.
3. **Simulation honesty:** every simulated part is labelled.
4. **Seed reveal:** safe only under the switch; reused seeds and expanded-only keys are excluded (3.4).
5. **Licences:** we build on others' code only where the licence allows, and credit them.
6. **Scope:** 12 days, hence the tiers below.

## 8. Scope and timeline
- **17 Dec:** throwaway spike measuring CPU and size for the seed check, an ML-DSA host call, and one SLH-DSA verification.
- **18–23 Dec (must):** crypto core, family-threshold account, successor registry, recovery, drill, single-address readiness page, README with a "How to run" section and AGENTS.md.
- **24–26 Dec (should):** Ed25519 canary, evacuation for common account state plus issuer-flag detection, network explorer, fee relay.
- **Only if ahead:** SLH-DSA family, lattice canary, ZK convenience path, agent/MCP tools.
- **27 Dec:** freeze, documentation, optional video.
- **28 Dec:** submit. The portal closes 30 Dec at 01:30 IST.

## 9. Deliverables
- Public repository: contracts, SDK and CLI, a web app (readiness page and drill viewer), a README with a "How to run" section, AGENTS.md, contract IDs, transaction hashes, and an optional demo video.

## Sources
- SDF, Stellar's Quantum Preparedness Update: https://stellar.org/blog/foundation-news/stellars-quantum-preparedness-update
- SDF, Introducing the Quantum Preparedness Plan: https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- Aha, ZK Proofs on Soroban proposal: https://theaha.co/sdf-zk-proposal/
- arXiv 2611.25663, seed proofs for Ethereum's post-quantum migration: https://arxiv.org/pdf/2611.25663
- The Defiant, RedStone report on Stellar RWA: https://thedefiant.io/news/defi/stellar-rwa-3-billion-defi-tvl-gap-redstone-report
- Phemex, Protocol 30 and 2027 key rotation: https://phemex.com/news/article/stellar-deploys-postquantum-signatures-via-protocol-30-plans-key-rotation-without-address-change-in-2027-101820
- DeFiLlama, Stellar quantum readiness: https://defillama.com/quantum-readiness/stellar
- Public X posts by Build on Stellar and Stellar (Manatee Wallet, EGEKEY, Perch, Tomer Weller's ML-DSA wallet example), read on 2026-12-16.
