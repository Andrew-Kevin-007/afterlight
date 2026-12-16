# Lifeboat: design

**Status:** direction approved by Kevin on 2026-12-16 ("finalise the idea ... we can start building right away"). This is the build specification.
- Start from `CLAUDE.md` at the repository root. It gives the order of work: setup, then the day-1 gates (`docs/gates/day1-gates.md`), then `superpowers:writing-plans` on this document.

**Event:** Stellar Hacks: Full Orbit, DoraHacks hackathon 2507. Rules, versions, limits and sources are in `docs/research/facts-and-sources.md`.

**Pitch:** Everyone else is building wallets for the post-quantum world. Lifeboat gets the accounts that already exist there, including the ones nobody is watching.

---

## 1. Intent and why

Every classic Stellar account (`G...`) is an Ed25519 public key, published by design. A large enough quantum computer running Shor's algorithm turns that public key into the private signing number and can sign anything for that account.

SDF's Quantum Preparedness Plan has three stages:
- **Stage 1 (live):** ML-DSA verification in Soroban for contract accounts (Protocol 30, CAP-87).
- **Stage 2 (targeted for Q1 2027):** post-quantum signers for classic accounts. The CAP is not published yet.
- **Stage 3 (timed to the threat):** retire Ed25519, with a recovery mechanism for accounts that do not migrate in time. This is still an open community discussion. SDF names "a zero-knowledge proof of ownership of the secret key" as one option.

In December 2026 this plan dominates SDF's posts: it is the pinned post, and SDF says it is "accelerating".

Lifeboat is a working answer to the open parts:
1. Protect accounts against the failure of any single family of signature mathematics.
2. Detect a demonstrated break and react automatically.
3. Freeze enrolled classic accounts in place on today's real network, with no signature needed at trigger time.
4. Recover ownership with a post-quantum zero-knowledge proof of seed knowledge, including for dormant accounts.
5. Propose, as an executable reference implementation, how the protocol itself could do same-address recovery after Ed25519 is retired.

**The insight it rests on.**
- An Ed25519 secret key is a 32-byte seed. The signing number is `clamp(SHA-512(seed)[0..32])`, and the address is that number times the base point (RFC 8032). A Stellar `S...` secret is that seed.
- Shor's algorithm recovers the signing number from the address, but not the seed: getting the seed back would mean inverting SHA-512.
- So once Ed25519 signatures stop counting, knowing the seed proves ownership, and the proof can be built from hashes alone. The PoKoS proof (6.6) does exactly this, in zero knowledge.

**Success:**
- A top-10 finish (prizes go to the top ten), ideally top 3.
- A credible contribution to SDF's Stage 3 discussion.
- Every claim a judge reads in the README can be confirmed by running one command or opening a transaction hash.

## 2. Goals, non-goals, anti-goals

**Goals**
- **G1 Protect.** Accounts keep their money when any single signature family breaks, and lose privileges rather than gain them as families fail.
- **G2 Detect.** A verifiable, one-way cryptographic status registry with canaries.
- **G3 Freeze.** Enrolled classic accounts can be frozen in place on the real network, by anyone, with no signature, the moment an alarm trips.
- **G4 Recover.** Ownership is proven with a hash-based zero-knowledge proof bound to the new keys. Registrations made with classical keys stay correctable.
- **G5 Demonstrate.** The Q-Day drill: one command, with public-testnet transaction hashes for every on-chain step.
- **G6 Propose.** A CAP-style draft plus a Rust reference implementation of protocol-level recovery that runs on real account snapshots.

**Non-goals**
- Another wallet competing with Manatee or Varial. The web app is only a drill viewer and a readiness page.
- Mainnet deployment or real funds.
- Post-quantum transaction envelopes or consensus. That is SDF's work; we document the dependency.
- An audited production product.

**Anti-goals** (failure even if it technically works)
- Presenting any simulated step as real.
- A drill that does not run end to end from a fresh clone.
- Calling a pairing-based component (BN254 Groth16, UltraHonk) quantum-safe.
- Handling or revealing a real user's seed, or touching mainnet funds.
- Any secret key, testnet included, in the repository, logs or drill output. The rules disqualify submissions that expose private keys.
- Twelve half-built components instead of five solid ones. The must tier comes first, always.

## 3. Constraints

- **Time.** Submissions opened 14 Dec 2026. The DoraHacks countdown is the official clock; it closes on 30 Dec 2026 at 01:30 IST (29 Dec UTC). We submit on **28 Dec**.
- **Submission requirements.**
  - A public repository with a README covering what it does, who it is for, how to run it, and what is unfinished or mocked.
  - It runs on Stellar testnet, with contract IDs or transaction hashes.
  - A "How to run" section (README or AGENTS.md) with setup steps, environment variables (no secrets) and the one command that starts the demo. A live link also counts. A video is optional.
- **Judging and official rules (read 2026-12-16).**
  - Scores: working product 30, innovation 25, market fit 25, code quality 20. Ties go to the higher working-product score.
  - Judges clone, build and run each submission and check its on-chain references. Claims they cannot confirm count as not done.
  - Only work done during the submission period is scored. The repository as it stood at the deadline is what gets judged.
  - Disqualifying:
    - exposing secrets or private keys;
    - hidden or misleading content aimed at the judging;
    - fake or borrowed on-chain evidence;
    - using several entrant accounts.
  - Eligibility: India is not excluded. The winning project's payee must, within 14 days of notice:
    - pass an identity check (Didit: photo ID and live selfie);
    - give a Stellar address they control;
    - file a tax form (W-8BEN for non-US persons).
- **Machine (checked 2026-12-16).** Windows 11, 16 GB RAM, i7-12650H (16 threads), 236 GB free on D: and 147 GB on C:.
  - Present: Node 26.15 (`D:\Apps\nodejs`), Python 3.13 (`D:\Apps\Python`), Git (`D:\Apps\Git`).
  - **Missing:** Rust, the Stellar CLI, the MSVC C++ build tools that Rust needs on Windows, Docker, and a working WSL. Only the WSL stub is present; it fails with `Wsl/CallMsi/Install/REGDB_E_CLASSNOTREG`.
  - Installing anything needs Kevin's yes. All toolchains, caches and images go on D:.
- **Kevin's standing rules.** See `CLAUDE.md`. The ones that shape the build:
  - no GitHub repository creation, push or publication without his yes;
  - Kevin submits on DoraHacks himself;
  - small reviewed commits;
  - never claim something works without running it;
  - at most three parallel agent tracks (weekly usage limit).
- **Versions (hackathon Resources tab, 2026-12-16).**
  - Protocol 30 "Bell" on mainnet and testnet.
  - Stellar CLI 30.0.1; Soroban Rust SDK 30.0.0; JavaScript SDK 17.4.0 (Node 22.12 or later).
  - OpenZeppelin `stellar-accounts` v0.8.x. v0.8.0 changed the digest that signers commit to, so v0.7.x clients cannot authorize a v0.8.0 account.
  - Current versions: https://developers.stellar.org/docs/networks/software-versions
- **Testnet limits (Stellar Lab "Network limits", read 2026-12-16; recheck at gate 1).**
  - Per transaction: 400 M CPU instructions; 41.9 MB memory; 132.1 KB transaction size; 16.4 KB of events plus return value; 400 footprint keys; reads of 200 entries / 200 KB; writes of 200 entries / 132.1 KB.
  - Contract Wasm 128 KiB; contract data entry 64 KiB; storage key 250 bytes.
  - Persistent entries live 7 days on creation (temporary entries 1 hour); the longest single extension is 6 months.
- **Platform facts (verified 2026-12-16; sources in the research file).**
  - CAP-87 (ML-DSA host functions) is implemented in Protocol 30.
  - CAP-71 (auth delegation) is final in Protocol 27.
  - CAP-72 (contract signers for G-accounts) is a draft and not live.
  - CAP-28 (Protocol 13) removes a pre-auth signer even when its transaction fails.
  - The classic transaction `Signature` type is at most 64 bytes, so ML-DSA signatures (2,420 / 3,309 / 4,627 bytes) cannot be classic signatures today.
- **Measured by the day-1 gates** (16 Dec; numbers and hashes in `docs/gates/results.md`): verification costs, pre-auth signer behaviour, the CAP-87 semantics and OpenZeppelin policy visibility.

## 4. Approaches considered and the decision

| Approach | What it is | Verdict |
|---|---|---|
| A. Contract wallet layer | A hybrid ML-DSA smart wallet | Rejected. Crowded (Manatee Wallet, EGEKEY, Perch, SDF's own ML-DSA wallet example), and it doesn't touch the open problem of existing accounts. |
| B. Protocol fork first | A new `RecoverClassicAccount` operation in a forked stellar-core, demoed on a private network | Rejected as the core, for three reasons. Same-address post-quantum signers on classic accounts mean inventing Stage 2's format ourselves (the 64-byte signature cap). A new operation means patching XDR across core, RPC, Horizon and the SDKs. And judges cannot verify private-network hashes. A stretch built on CAP-72 was also considered, then skipped (6.13). |
| **C. Layered system (chosen)** | Everything today's protocol allows runs on public testnet. Protocol-level recovery comes as a CAP-style draft plus an executable Rust reference implementation. An experimental core was considered and skipped (6.13). | **Chosen.** Maximum verifiable work, and the protocol contribution stays real and runnable. |

Ideas dropped for this event: an on-chain "authorized participant" vault for tokenized funds (the backup idea), a stablecoin clearing house, an agent clearing house, and several consumer and gamified ideas. Kevin chose technical depth over comedy for this event.

**Review by a second model (GPT 6.2, 2026-12-16), outcome:**
- **Accepted:**
  - PoKoS as the main recovery route.
  - Checkpoint-aware eligibility that respects signer weights.
  - Correctable enrollment.
  - Degraded modes, where a family failure reduces privileges.
  - Fee reimbursement bound to purpose, nonce and cap.
  - A monotonic status registry and multi-family canaries.
  - The three-act demo.
- **Modified:**
  - The native core fork became a gated stretch built on CAP-72, instead of a newly invented operation.
  - Revealing a seed is allowed as a fallback after Ed25519 retirement. Stellar wallets derive keys with SLIP-10, which for Ed25519 allows only hardened derivation, so one revealed account seed exposes neither the mnemonic nor sibling accounts.
- **Rejected:** six parallel tracks (three is the maximum). GPT also asked for the canary to use a derived curve point, which was already the design.
- **Added by Claude:** pre-authorized freeze transactions (6.4), optimistic verification on Soroban (6.6), and on-chain leaf tracking for stateful hash-based signatures (6.1).

## 5. Architecture

```
                         PUBLIC STELLAR TESTNET (real, verifiable)
  owner ──CLI / web──► lb-account      OpenZeppelin smart account + Lifeboat family policy + verifiers (6.2)
                       lb-status       canaries + one-way crypto status registry (6.3)
                       lb-succession   enrollment, correction, PoKoS claims, lifeboat records (6.4-6.7)
                       lb-relay        bound fee reimbursement (6.8, should)
  classic G-accounts ◄─ pre-authorized freeze transactions sourced from trigger accounts (6.4)
  keeper ── watches lb-status ─► submits freezes; re-verifies every claim; challenges invalid ones
  prover (native, 3-6 GB RAM) ─► PoKoS proof (~66-69 KB) ─► anyone verifies (~79 ms) / verifier committee

                         PROTOCOL TRACK (runnable, not a live network)
  docs/protocol/cap-draft-classic-recovery.md + crates/lb-protocol-ref:
  recovery state transition over real account snapshots (stellar-xdr types), native PoKoS verification

                         SKIPPED (6.13)
  experimental stellar-core fork: not built; its plan becomes the CAP draft's implementation notes
```

## 6. Components

### 6.1 Signature families and schemes
| Family | Schemes | How it is verified on Soroban |
|---|---|---|
| Elliptic | Ed25519, P-256 (passkeys) | Host functions (Ed25519 verify, secp256r1 verify). Shor breaks the whole family at once. |
| Lattice | ML-DSA-44/65/87 (default ML-DSA-65) | CAP-87 host functions. Read CAP-87's message and context semantics **before** choosing the client signing library: it must produce FIPS 204 final signatures that the host accepts. |
| Hash-based | SLH-DSA-SHA2-128s (stateless; chosen by gate 1: 121-136 M CPU) | Wasm. |

### 6.2 `lb-account`: the family-policy account (must)
**Preferred shape: a plug-in for OpenZeppelin smart accounts** (`stellar-accounts` v0.8.x). Their framework splits authorization into three parts:
- context rules: which operation;
- signers: delegated addresses, or external keys checked by verifier contracts;
- policies: external contracts that enforce limits and can keep state.

Lifeboat ships:
- **Verifier contracts per scheme:**
  - OpenZeppelin's Ed25519 and WebAuthn (P-256) verifiers;
  - an ML-DSA verifier that calls the CAP-87 host functions (check Perch's `perch-mldsa-verifier` 0.2.0, and its licence, before writing one);
  - the hash-based verifier.
- **The family policy contract.** It maps each verifier to its family, reads `lb-status`, and enforces the table below.

Then any wallet built on Smart Account Kit can adopt Lifeboat without migrating. That is the market-fit story.

**Settled by gate 1f** (spike: `spikes/gate1-costs/oz-policy/`):
- A policy sees which signers authenticated and can read `lb-status`; this shape is used.
- `stellar-accounts` is pinned to main revision `a3725b841f2209cb686e7597258b71e852c928f1`. The v0.8.0 tag pins soroban-sdk 28, which has no ML-DSA host functions.
- External signer keys are capped at 256 bytes. An ML-DSA signer stores SHA-256(public key); the public key travels with the signature and the verifier checks the hash.
- The caller chooses the context rule, so every rule on the account carries the family policy.

**Fallback (not needed after gate 1f):** a minimal custom account (`__check_auth`) with the same rules.

**Signers.** Every signer has a family and a scheme. ML-DSA public keys are 1,312 / 1,952 / 2,592 bytes; they fit in one 64 KiB entry. Mind the storage rent.

**Operation classes** come from the authorization context: the contract and function called, plus arguments such as the amount.

| Class | Meaning | All families healthy | One family broken | Two families broken |
|---|---|---|---|---|
| S | Payment ≤ daily limit L | 2 healthy families | 2 healthy families, limit L/10 | not allowed |
| B | Payment > L | 3 healthy families | not allowed | not allowed |
| R | Signer or policy change | all healthy families + delay D_R (cancellable) | all healthy families + delay 2·D_R | not allowed |
| E | Evacuation to the destination fixed at setup | 2 healthy families | 1 healthy post-quantum family | the last healthy post-quantum family |

- **Principle:** a cryptographic failure reduces privileges; it never makes spending easier.
- A broken family's signatures are ignored.
- The daily limit uses a rolling window. L, D_R and the evacuation destination are set at creation. The drill uses short values (ledgers, not days).
- An account with fewer than three families is allowed: wherever the table says "3" or "2", read "all the families the account has" if it has fewer. A two-family account that loses one family can therefore only rotate (R) or evacuate (E).

### 6.3 `lb-status`: cryptographic status registry and canaries (must: the Ed25519 canary and the drill instance)
- **State per family:** `Healthy` or `Broken { evidence, ledger }`. It only moves from Healthy to Broken. There is no admin function and no Wasm update function, so the contract is immutable. A global `recovery_epoch` counts break events.
- **Ed25519 canary:**
  - **Key.** P is a nothing-up-my-sleeve point. Hash `LIFEBOAT/CANARY/ED25519/v1 ‖ network_id ‖ counter` until the 32 bytes decode to a valid point, multiply by the cofactor 8, and reject small-order results. Publish the derivation script so anyone can recompute P. RFC 9380 hash-to-curve is acceptable instead, if a trustworthy implementation exists. Nobody knows P's discrete logarithm.
  - **Bounty.** A bounty in test XLM is locked behind P.
- **Claim:** `claim(claimant, sig)`.
  - It verifies an Ed25519 signature by P over `LIFEBOAT/CANARY/CLAIM/v1 ‖ network_id ‖ contract_id ‖ claimant`.
  - If the signature is valid, it pays the bounty to `claimant` and sets Elliptic to Broken.
  - Binding the claimant means nobody can copy a claim out of the mempool.
- **Drill instance:** the same code, deployed fresh on every drill run, with a canary key that run generates (the key is a constructor argument), so the drill can trip it. A tripped registry stays tripped forever, so no run ever reuses another run's instances (6.11).
  - Drill accounts point only at their own run's registry.
  - The production-mode registry (the nothing-up-my-sleeve key) is deployed once and never tripped. Its contract ID is the canonical one in the README.
  - Every drill output carries this label.
- **Stretch:**
  - **Lattice canary.** An ML-DSA public key with hash-derived `rho` and `t1`, so no secret is known. Do not claim its security argument until it has been checked.
  - **Hash canary.** A SHA-256 collision bounty. The precedent is Peter Todd's hash-collision bounties, whose SHA-1 bounty was claimed in 2017; verify that before citing it.
- **Stated limitation:** a canary proves a demonstrated break. It says nothing about a silent attacker.

### 6.4 Pre-authorized freeze lifeboats for classic accounts (must; gate 2 confirms the mechanics)
Stellar already has a hash-based signer: the **pre-authorized transaction** signer. A specific transaction's hash is a signer, so that exact transaction needs no signature.

> **Open before building this section (16 Dec).** Gate 2 confirmed the mechanics, and also showed that F as described here can be submitted by anyone at any time, locking the account while nothing is broken (`docs/gates/results.md`, row 2+0). A fix was measured (rows 2+a to 2+e); it awaits Kevin's approval.

**Arming.** Done by the owner while Ed25519 is safe, signed with the account's current key:
1. **Create T.** Transaction 1 creates a trigger account T, funded with its minimum balance plus a fee reserve. Then read T's sequence number s.
2. **Build the freeze transaction F:**
   - Source T, sequence number s + 1.
   - Operations with operation source G: `SetOptions` operations that set the master weight to 0 and remove every other Ed25519 or signed-payload signer (one signer per operation).
   - Nothing else. Any failing operation fails all of F, and under CAP-28 a failed F still burns the pre-auth signer, so F stays minimal. A `ManageData` marker would need one more base reserve on G, so leave it out and record the freeze in `lb-succession` instead.
   - No upper time bound. On Q-Day fees may surge, so the keeper can wrap F in a fee-bump transaction (CAP-15) and pay the fee itself. F's own fee can stay modest.
3. **Install the signer.** Transaction 2 has source G (so T's sequence stays at s) and is signed by G and by T's own key. It:
   - adds the signer `PRE_AUTH_TX(hash(F))` to T;
   - sets T's master weight to 0, keeping T's thresholds at 1 or more;
   - adds the same signer to G, with weight at or above G's high threshold.
4. **Record** `(G, T, hash(F), envelope of F)` in `lb-succession`, so any keeper can submit F.

**Trigger.** When `lb-status` reports Elliptic Broken, anyone submits every recorded F, directly or fee-bumped. There is no signature to forge. Nobody can move T's sequence number, because T has no usable signer left. So a quantum attacker cannot block F.

**Properties.**
- G keeps its address, trustlines (including issuer-authorized ones) and balances.
- G's everyday transactions do not invalidate F, because F uses T's sequence number.

**Rules.**
- Rebuild ("refresh") F whenever G's signers or thresholds change.
- Before submitting, the SDK checks G's current signers, thresholds and reserves against F, and refuses a stale lifeboat. A failed F burns the signer.

**Limitations** (stated in the README):
- It only beats attackers who have not yet struck that account. A silent attacker holding G's signing number could remove the pre-auth signer first.
- A frozen account stays locked until protocol-level recovery (6.12, 6.13).

**Gate 2 confirms on testnet:**
- a pre-auth signer on G authorizes G's operations when the transaction source is T;
- T can execute F with master weight 0;
- a fee-bumped F works;
- the CAP-28 behaviour on failure.

### 6.5 `lb-succession`: correctable enrollment, claims and lifeboat records (must)
One contract holds the successor state for each account. The builder may split it.

**States:** `None → ProvisionalClassical → (on Elliptic Broken) Correcting → Final`, plus `ProvisionalProven` for enrollments backed by a proof.

**Entry points:**
- **`enroll(G, successor_policy, config_snapshot)`:**
  - Requires `G.require_auth()` (classic Ed25519 today) and works only while Elliptic is Healthy.
  - Records the successor policy. It also records the signer configuration declared at enrollment, **for information only**: whoever holds G's classical key can write that snapshot, an attacker included, so it never grants eligibility (6.7).
  - Cannot replace a `ProvisionalProven` or `Final` entry. A classical enrollment only ever replaces another classical one.
  - The SDK re-enrolls whenever the signers change.
- **Lifeboat records (6.4)** are append-only and keyed by `hash(F)`. Classical authorization can add a record but never change or remove one. The keeper submits every record whose hash is still a pre-auth signer on G, so junk records added by an attacker cost nothing.
- **`enroll_with_proof(...)`:** the same, with a PoKoS proof. The result is `ProvisionalProven`.
- **On Elliptic Broken:**
  - Every `ProvisionalClassical` entry enters `Correcting` for W ledgers.
  - New classical enrollments are refused.
- **`contest(G, claim)` during W:** a valid PoKoS claim (6.6) for **G's own master key** replaces a classical entry. A silent attacker who enrolled first therefore loses: holding G's signing number let them enroll, but they cannot prove the seed.
- **`finalize(G)`:** after W with no successful contest, or after a proven claim's window ends. It increments `migration_nonce`.
- **Conflicting proven claims:** two valid seed proofs for the same key mean the seed itself has leaked. Freeze the entry and flag it.

**Successor policy:** either an `lb-account` address, or a list of `(family, scheme, public-key hash)` with thresholds. `successor_policy_hash` is the SHA-256 of its canonical XDR (`to_xdr`).

**Why it matters for RWA:**
- An attacker cannot send issuer-authorized assets to an account of their own that the issuer never authorized. Their main route is taking over the account itself, and the correction window blocks it.
- They could still move assets between issuer-authorized accounts that they have also broken. The issuer sees that on-chain and, if clawback is enabled, can reverse it.

### 6.6 Recovery claims with PoKoS (must: proof CLI + optimistic verification)
**PoKoS** is the Ed25519 proof of knowledge of seed from `solana-program/ed25519-pokos-program`, crate `ed25519-pokos` (Apache-2.0; paper: IACR ePrint 2025/1368).
- It is a Plonky3 STARK built only from hashes, so a quantum computer does not break it.
- Its statement is `(commit_of_seed, public_key, context)`.
- Its README reports: log blowup 10 (default) gives about 66 KB, about 5.6 GB peak memory and about 1.8 s; log blowup 9 gives about 69 KB, about 2.9 GB and about 1.5 s. Verification takes about 79 ms. Every setting reaches 100 bits of conjectured security.
- Its on-chain program and staged verifier are still placeholders.
- Pin an exact commit, and credit it in NOTICE.

**Context binding** (prevents replay and front-running). The context is the SHA-256 of:
```
"LIFEBOAT/POKOS-CTX/v1" ‖ network_id ‖ succession_contract_id ‖ account_id (32) ‖ signer_pubkey (32)
‖ config_hash ‖ successor_policy_hash ‖ recovery_epoch (u32 BE) ‖ migration_nonce (u64 BE)
```
- A proof made for one successor, account, network or epoch is useless for any other.
- For multisig, each eligible signer gives one proof, all bound to the same successor policy.

**Verification routes** (gate 1d chose R3: the Wasm verifier needs 10.7 G CPU instructions against a 400 M limit, and 232-364 KB of Wasm against 128 KiB):
- **R1, direct Soroban verification:** the Plonky3 verifier compiled to Wasm. The budget is 400 M instructions and the Wasm cap 128 KiB. A 79 ms native verification probably still exceeds that in metered Wasm, but measure it rather than assume (2-hour time box).
- **R2, staged on-chain verification** across several transactions. Stretch.
- **R3, optimistic verification (must):**
  1. `submit_claim` carries the proof bytes as an argument. A 66-69 KB proof fits the 132.1 KB transaction limit, so anyone can fetch it by transaction hash. The contract stores the proof's SHA-256 and the statement.
  2. The claim is accepted after W ledgers unless challenged. Anyone can verify it natively in about 79 ms with `lifeboat verify`, and the keeper re-verifies every claim automatically.
  3. `challenge(claim_id)` is resolved by a verifier committee: k-of-n ML-DSA-65 signatures over `(claim_id, proof_hash, verdict)`, checked with the CAP-87 host function.
  4. In the hackathon the drill runs the committee keys, and this is labelled as a trust assumption. In production they would be independent parties, or the committee is replaced by R2.
  5. The correction window W of 6.5 is the same window.
- **R4, native:** always used in the reference implementation (6.12).

**Prover UX:**
- `lifeboat prove` reads the seed from an interactive prompt or stdin. It never logs the seed and never sends it anywhere.
- It runs as a short-lived native process, never in a browser, because PoKoS does not wipe its working memory.
- The crate fixes log blowup 10 (its settings are private): proving peaks at 5.1 GiB, so the README states that the drill needs about 8 GB of RAM. Never go below 100 bits of conjectured security.

**Commit-reveal fallback (should):**
1. **Commit:** post `SHA-256(seed ‖ successor_policy_hash ‖ salt)`.
2. **Wait** D ledgers.
3. **Reveal:** the contract re-derives the public key from the seed (SHA-512 plus one Ed25519 scalar multiplication in Wasm; gate 1 measures it).

- The earliest valid commitment wins.
- The contract **refuses any reveal while Elliptic is Healthy**, because revealing a seed before retirement hands over the key.
- Excluded, and stated in the README: keys stored only as the expanded signing number, and seeds reused on other Ed25519 chains.

### 6.7 Eligibility rules (in full in the reference implementation; contracts anchor to the master key)
Recovery authority comes from the account's signer configuration at a trusted **checkpoint** ledger. In the protocol, that is the ledger where Ed25519 is retired, or an earlier ledger the community chooses. The high threshold applies.

| Configuration at checkpoint | Treatment |
|---|---|
| Sole master key, weight > 0 | A PoKoS proof of the master seed |
| Rotated Ed25519 signers | Proofs for signers in the checkpoint configuration, total weight ≥ high threshold |
| Multisig | Proofs whose weights meet the high threshold |
| Master weight 0 | The master seed contributes nothing |
| Pre-enrolled successor (`ProvisionalProven` / `Final`) | Honored |
| Pre-auth signers | Authorize only their exact transaction (for example the freeze); no recovery weight |
| HashX signers | Hash-based, but a revealed preimage can be front-run. No recovery weight unless the preimage is revealed inside a context-bound claim (an open question in the draft) |
| Delegated contract signers (CAP-72, future) | Evaluated through their own authorization |
| Insufficient recoverable authority | Stays frozen pending another mechanism |

**Fundamental limitation** (stated in the README and the CAP draft):
- If an attacker silently changed an account's signers before the checkpoint, their changes look exactly like the owner's.
- The draft discusses, as an open question, letting proofs against an earlier trusted checkpoint contest later configurations.

**On testnet (contracts):**
- Eligibility is anchored to G's own master key: a claim must be a PoKoS proof whose public key is G's account ID.
- Contracts never trust a signer snapshot. Soroban cannot read classic signer lists, and the snapshot recorded at enrollment can be written by an attacker.
- Multisig, rotated keys and master weight 0 are handled only in the protocol track, where the checkpoint is trusted ledger state. The README states this limitation.
- Accounts that never enrolled are recovered only in the protocol track.

### 6.8 `lb-relay`: bound fee reimbursement (should)
- **The relayer.** It is the transaction source for `lb-account` invocations, or fee-bumps them.
  - OpenZeppelin Relayer already sponsors fees through its Channels service. Use it if it can submit these invocations, and add only the reimbursement contract.
- **Reimbursement.** The account repays through an authorized invocation `reimburse(relayer, max_fee, purpose_hash, expiry_ledger, nonce)`.
  - Soroban authorization entries already bind the arguments, nonce and expiry.
  - The contract also caps the amount and consumes the nonce.
- **Documented limitation:** the relayer still signs the transaction envelope with Ed25519 until the protocol changes, and consensus is SDF's work.

### 6.9 Evacuation planner (should)
**Reads** a classic account through Horizon and RPC (read-only):
- native and trustline balances with their authorization flags, plus issuer flags (`AUTH_REQUIRED`, `AUTH_REVOCABLE`, `CLAWBACK_ENABLED`);
- offers, liquidity-pool shares, claimable balances and sponsorships;
- data entries and signers;
- Stellar Asset Contract balances. Blend positions are a stretch.

**Builds a dependency graph** with four node kinds:
- `ExecutableNow`: can move to an `lb-account` through the Stellar Asset Contract.
- `IssuerDependent`: the destination needs the issuer's authorization, so recommend same-address protection (freeze plus succession).
- `ProtocolDependent`: needs Stage 2 or 3, or CAP-72.
- `Blocked`: for example, open liabilities.

**Outputs** an ordered plan with fee estimates and a simulation. It executes only `ExecutableNow` steps, and only on testnet accounts the user controls.

### 6.10 Readiness explorer (should)
- **Per address:** exposure, value at risk, enrolled or not, lifeboat armed or not, and the plan from 6.9.
- **Network-wide:** value with no post-quantum path, and value in dormant accounts.
  - Source: Stellar's public BigQuery dataset (Hubble), if Kevin approves a Google Cloud project.
  - Otherwise a labelled sample through Horizon.

### 6.11 CLI, keeper, SDK, web, and the judges' path
- **`lifeboat` CLI.** Rust, clap derive. Follow the conventions of Kevin's `D:\Core\etch`: edition 2024, clap, ed25519-dalek. Commands (the builder may rename them):
  - `drill`
  - `account create|add-signer|pay|rotate|evacuate`
  - `lifeboat arm|refresh|status|trigger`
  - `enroll|claim|contest|finalize`
  - `prove|verify`
  - `keeper run`
  - `plan <G...>` (should)
  - `protocol-sim` (runs 6.12)
- **Scalar-only attacker signer** (drill only). It signs Ed25519 using only the expanded signing number, with a random nonce prefix. Verification never checks how the nonce was made, so this is exactly what an attacker holding Shor's output can do. `ed25519-dalek`'s `hazmat` module (`ExpandedSecretKey`, `raw_sign`) is the expected route; check its API.
- **Web.** The drill viewer is a must; the readiness page is a should.
  - A small app reads the drill's JSON output and shows the three acts, with a stellar.expert testnet link for every transaction hash.
  - It needs no wallet. The framework is the builder's call, and it must start with one command.
- **Deployment model.** A tripped registry can never be reset, so every drill run needs its own instances.
  - Contract code is uploaded to testnet once, and its Wasm hashes are recorded in the repository.
  - Uploaded code is content-addressed, so each drill run deploys fresh instances from those hashes (drill registry, succession, policy, and verifiers as needed), cheaply and without a build.
  - The release Wasm is committed under `contracts/dist/` with its SHA-256 hashes. CI rebuilds it with the pinned toolchain and checks that the hashes match. `lifeboat deploy` re-uploads it if the code has expired or testnet was reset.
  - At deploy time, extend the TTL of the uploaded code and of the production registry to the 6-month maximum. Per-run instances may expire.
  - The README lists the Wasm hashes, the production registry ID, and one recorded evidence run with its instance IDs and transaction hashes. Each judge's run prints its own.
- **Judges' path.** Judges clone, build and run. Running the drill needs only Rust: `lb-cli` talks to RPC and Horizon itself, so the judge's machine needs no Stellar CLI and no Wasm target. Provide three routes:
  1. One command: `cargo run --release -p lb-cli -- drill --network testnet`.
  2. Prebuilt binaries for Windows, Linux and macOS, built by CI and attached to a GitHub release (needs Kevin's yes).
  3. A live link: the drill viewer hosted as a static site showing the evidence run (needs Kevin's yes).

  Document the full contract build (`stellar contract build`) and `cargo test` separately.
- **Secrets.** No secret key, testnet included, is ever written to the repository, logs or drill output. Drill keys live in memory, or in a gitignored local folder (`.lifeboat/`).

### 6.12 Protocol track: CAP-style draft and reference implementation (must)
- **`docs/protocol/cap-draft-classic-recovery.md`:** "Recovery of classic accounts after Ed25519 retirement". Clearly marked as an independent proposal, not SDF's. It covers:
  - **Motivation:** building on SDF's Stage 3.
  - **Semantics:** the successor is a CAP-72 delegated signer (the owner's post-quantum smart account), or post-quantum signer types once Stage 2 defines them.
  - **Mechanism:** PoKoS proofs with the 6.6 context binding, the checkpoint rules of 6.7, and a correction window.
  - **Specification:** an XDR sketch and the ledger invariants (at most 20 signers, `numSubEntries`, reserves, `signerSponsoringIDs` bookkeeping).
  - **Security considerations and open questions:** silent changes before the checkpoint, hashX, and disputes across several checkpoints.
  - **Implementation notes:** where the change would land in stellar-core, from the unbuilt plan in 6.13.
- **`crates/lb-protocol-ref`:** a pure state transition over `stellar-xdr` crate types:
  - `retire_ed25519(snapshot)`, then `apply_recovery(snapshot, claim) -> Result<LedgerDelta>`.
  - Delegated signers are modelled as a local extension type that mirrors the CAP-72 draft.
  - It verifies PoKoS natively and checks the ledger invariants.
  - **Tests:** property tests over generated signer configurations, plus fixtures fetched read-only from real testnet account entries (RPC `getLedgerEntries`).
  - **`lifeboat protocol-sim`** runs it and prints each account entry before and after.

### 6.13 Experimental core (skipped on 16 Dec)
**Status: not built.** WSL isn't installed, setup alone would cost one track about two days, and judges would have to pull a large custom image to confirm anything. The CAP draft and the runnable reference implementation carry the protocol track. The plan below is kept as the draft's implementation notes and is not reopened during the hackathon.

- **Fork stellar-core.** First look for an existing CAP-72 prototype: branches or pull requests by the CAP's author.
- **Implement:**
  - Ed25519 retirement for non-exempt accounts after ledger N, with fee-paying relayers exempt;
  - CAP-72 delegated signers, if a prototype makes this tractable;
  - a native recovery path that uses the `lb-protocol-ref` logic and the PoKoS verifier through core's Rust bridge.

## 7. The Q-Day drill (demo script)
`lifeboat drill --network testnet` creates fresh accounts (friendbot) and deploys fresh drill contract instances on every run (6.11). It writes `out/drill-<timestamp>.json` and `docs/testnet-evidence.md`. The output holds public keys and hashes only, never secrets.

**Setup.** A drill issuer creates two test assets:
- `LUSD`, a plain asset;
- `LFUND`, with `AUTH_REQUIRED` and `AUTH_REVOCABLE`, standing in for a regulated tokenized fund.

It then creates four accounts:
- **A Ordinary:** a classic account, Ed25519 only, holding 1,000 LUSD.
- **B Protected:** an `lb-account` with all families, holding 1,000 LUSD.
- **C Protected classic:** a G-account holding an issuer-authorized trustline with 1,000 LFUND, with its lifeboat armed (6.4) and enrolled (6.5).
- **D Dormant:** a classic account, never enrolled, holding 1,000 LUSD.

**Act I, Before.** Balances, policies, the armed lifeboat and the canary bounty, plus a snapshot of every account entry (the checkpoint). `[TESTNET]`

**Act II, Q-Day.** The attacker process receives only the signing numbers of A, B's elliptic key, C and D, never the seeds. This simulates Shor's output. `[SIMULATED CAPABILITY, REAL TRANSACTIONS]`
1. Earlier, while still silent, the attacker used C's signing number to re-enroll C with the attacker's own successor. `[TESTNET]`
2. The attacker drains A and D. On today's network a dormant account is as exposed as an ordinary one; Act III shows the fix. `[TESTNET]`
3. The attacker claims the drill canary, which marks the elliptic family as broken. `[TESTNET, DRILL KEY]`
4. The keeper submits C's freeze with no signature. C keeps its address and its LFUND trustline. `[TESTNET]`
5. The attacker tries B with elliptic signatures and is rejected, both before and after the alarm. `[TESTNET]`
6. The attacker tries to move C's LFUND and is rejected. `[TESTNET]`
7. The attacker submits a recovery claim with a forged proof. The keeper verifies it natively and challenges it, and the committee rejects it. `[TESTNET + COMMITTEE]`

**Act III, The Lifeboat.**
1. C's owner contests the attacker's enrollment with a real PoKoS proof bound to the owner's successor, and wins. `[TESTNET]`
2. B's owner rotates out the elliptic signer and keeps using B. If gate 1 cut the hash family, B has two families and this step shows evacuation instead. `[TESTNET]`
3. `protocol-sim` loads the Act I snapshots of C and D (the checkpoint) and retires Ed25519 there. It shows that the attacker's Ed25519 authorization now fails, then applies the owners' PoKoS recovery claims: same address, trustlines untouched, a delegated post-quantum signer installed. The attacker has no seed and cannot produce a claim. `[REFERENCE IMPLEMENTATION]`

**Closing line:** "Same address. Same assets. New cryptography."

Every on-chain step prints its transaction hash. Every simulated element carries its label in the CLI output, the JSON, the web viewer and the README.

## 8. Verification
- **Contracts:** soroban-sdk test utilities.
  - Property tests (proptest) for operation classification and degraded modes.
  - State-machine tests for `lb-succession`, `lb-status` monotonicity and the claim windows.
- **Test vectors:**
  - RFC 8032 for Ed25519 seed derivation;
  - a FIPS 204 subset for ML-DSA through the host function;
  - FIPS 205 or RFC 8554 for the hash family;
  - PoKoS proofs generated by the pinned crate.
- **Adversarial cases:**
  - claim replay across contexts, a wrong epoch or nonce, the wrong network;
  - front-running a commit-reveal, and a reveal while Healthy;
  - an attempt to un-break a family;
  - relayer over-claiming, and stale freeze transactions;
  - a multisig threshold bypass, and master weight 0;
  - a classical enrollment after the break, and conflicting proven claims.
- **Integration:** the drill itself on testnet. If Docker is ever installed, a local network (`stellar container start`) gives repeatable runs.
- **Quality gates (Kevin's rules):**
  - at least 80% line coverage on the Rust crates (cargo-llvm-cov);
  - mutation testing on the policy and succession logic (cargo-mutants);
  - a secret scan of the repository and the drill output;
  - code-reviewer after each feature, and security-reviewer before submission;
  - a fresh-clone run of the one command before submitting.

## 9. Repository layout (proposed; the builder may adjust)
```
lifeboat/
  CLAUDE.md            session handoff and rules (entry point for agents)
  README.md            judges' entry point (written on 26 Dec)
  AGENTS.md            "How to run" for judges and agents
  NOTICE               attributions (PoKoS, Apache-2.0; others as used)
  contracts/           lb-account (policy + verifiers), lb-status, lb-succession, lb-relay
  contracts/dist/      release Wasm + SHA-256 hashes (CI checks them against a fresh build)
  crates/              lb-crypto, lb-protocol-ref, lb-cli (binary: lifeboat)
  web/                 drill viewer, readiness page
  spikes/              day-1 gate code (throwaway; delete or label before the freeze)
  docs/                this spec, gates (+ results.md), research, protocol/, testnet-evidence.md
  .github/workflows/   CI: tests, coverage, secret scan, release binaries (on Kevin's yes)
  out/                 drill outputs (gitignored except one example run)
```
- **Licence:** Apache-2.0 is proposed (it matches PoKoS). Kevin decides.
- **Testnet resets:** SDF resets testnet periodically. A `lifeboat deploy` command redeploys the contracts and rewrites the recorded IDs if they are gone.

## 10. Scope tiers
- **Must:**
  - `lb-account` with degraded modes.
  - `lb-status` with the Ed25519 canary and the drill instance.
  - The pre-auth freeze lifeboat, and `lb-succession` with correction.
  - PoKoS `prove`/`verify`, and R3 optimistic verification with the committee.
  - The drill (all three acts) and the web drill viewer.
  - `lb-protocol-ref` and the CAP draft.
  - README, AGENTS.md and testnet evidence.
- **Should:**
  - The commit-reveal fallback and `lb-relay`.
  - The evacuation planner, and the readiness explorer (per address first).
  - The hash-based family, if gate 1 makes it borderline.
  - The hosted live link and release binaries.
- **Stretch:**
  - R2 staged on-chain verification. It gets spare time first: it removes the committee trust assumption, and judges can see it on testnet. Start it only if gate 1d shows the verifier nearly fits.
  - The lattice and hash canaries.
  - Blend positions in the planner, and agent/MCP tools.
- **Rule:** nothing from a lower tier starts while a must item is red.

**The five solid pieces** (the anti-goal in section 2): the drill, the canary registry, the freeze lifeboat, PoKoS succession, and the protected account. Everything else serves them.

**Why `lb-account` is must although approach A was rejected.** Its point is not ML-DSA verification, which is the crowded part. Its point is the family-health policy: privileges that shrink when `lb-status` reports a break. The drill needs one protected account to show that.

**Build order: a thin end-to-end drill first, then depth.** By the end of 21 Dec, the drill runs all three acts with minimal versions:
- `lb-status`: the drill instance only (Ed25519 canary, Healthy to Broken).
- The freeze lifeboat for C.
- `lb-succession`: `enroll`, `contest` with a PoKoS claim, and `finalize`, plus R3 with the committee.
- `lb-account`: two families (elliptic and lattice), classes S and E only, no delays.
- `protocol-sim`: the single-master-key case.
- The web viewer: reads the JSON and links the hashes.

Then deepen, in this order:
1. the full 6.2 table (B, R, delays, L/10);
2. the hash family;
3. multisig and rotated-key eligibility in `lb-protocol-ref`;
4. the full CAP draft;
5. polish.

**Cut order if the drill isn't green on 23 Dec** (first cut first):
1. web viewer polish (keep the CLI output and the evidence file);
2. the hash family;
3. R-class delays and the L/10 mode;
4. multisig cases in `protocol-sim` (keep the single key);
5. the CAP draft shrinks to a two-page spec.

**Never cut:** the drill's on-chain steps with hashes, the freeze, PoKoS claims with context binding, the labels, and the README.

## 11. Schedule (three tracks, merged daily)
- **Track 1, contracts and crypto:** `lb-account` (policy + verifiers), `lb-status`, `lb-succession`, the hash family.
- **Track 2, proofs and protocol:** PoKoS integration, R3, `lb-protocol-ref`, the CAP draft.
- **Track 3, drill and product:** CLI, keeper, drill, web viewer, docs, evidence.

| Date | Work |
|---|---|
| 17 Dec | Kevin's yes on installs, and on a private GitHub repository (push daily: the history proves hackathon-period work). Set up toolchains on D:. Run gates 1-3 (`docs/gates/day1-gates.md`). Then `superpowers:writing-plans`. |
| 18 Dec | Pick the hash family and the PoKoS route. Start the must tier. |
| 19-22 Dec | Build the must tier: the thin end-to-end drill by the end of 21 Dec (section 10), then depth. Merge daily; code review per feature. |
| 23 Dec | Drill green end to end on testnet (Acts I-II), and Act III via `protocol-sim`. If it isn't green, apply the cut order (section 10). |
| 24-25 Dec | Should tier, only if the must tier is green. |
| 26 Dec | README, AGENTS.md, video script; security review and fixes. |
| 27 Dec | Feature freeze. Fresh-clone run of the one command on a clean machine or account. Optional video. |
| 28 Dec | Kevin makes the repository public (his yes) and submits on DoraHacks himself. The repository as it stands at the deadline is what gets judged. |

Plan the days around Kevin's working hours, which are in his memory.

## 12. What is left to the builder
- Contract internals, storage layout and naming; whether `lb-succession` is split.
- How the family policy composes with OpenZeppelin's spending-limit policy.
- The client libraries for ML-DSA, SLH-DSA and Ed25519, chosen to match the host semantics (6.1).
- The web framework and the CLI command names.
- Demo constants (L, D_R, W, D, bounty size), chosen so the drill runs in a few minutes.
- How the committee keys are generated and stored for the drill. Never commit secrets.

**Already settled by Claude after the builder check (16 Dec; Kevin may override):**
- **Per-run deployment** of drill contract instances from uploaded code, with the release Wasm committed and checked by CI (6.11).
- **Testnet recovery anchored to G's master key.** Proven entries beat classical ones, and lifeboat records are append-only (6.5, 6.7).
- **The build order, cut order and "five solid pieces"** (section 10).
- **Solo, with agent tracks,** unless Kevin says he has teammates.
- **Gate 4 skipped:** no experimental core (6.13). Kevin asked for the best option on 16 Dec, and this was the recommendation.
- **Source verification as a should:** publish the contracts through Stellar's contract build-verification flow (SEP-55 with the stellar-expert build workflow; check), so stellar.expert shows them as source-verified.

## 13. Open questions only Kevin can answer (most important first)
1. **Installs:** the MSVC C++ build tools (admin rights), Rust and the Stellar CLI, all on D:. Every Rust deliverable is blocked without them.
2. **Teammates:** solo is assumed. Does anyone else build with Kevin? That changes how the three tracks are staffed.
3. **GitHub:** which account or organisation hosts the repository, and its name? Create it now as private, and push daily?
4. **Licence:** Apache-2.0 is proposed.
5. **Network statistics:** a Google Cloud project for the BigQuery data, or a labelled sample?
6. **Video:** who records the optional demo video?
7. **Later, on 26-27 Dec:** host the live drill viewer, and publish release binaries through CI?
8. **Later, on 27-28 Dec:** post the CAP draft to Stellar's protocol discussions, so SDF and the community can respond to it?
