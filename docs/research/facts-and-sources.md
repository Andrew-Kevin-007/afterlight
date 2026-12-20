# Facts and sources

Everything here was read on 2026-12-16 unless marked otherwise. "Unverified" means it came from memory or a secondary source and must be checked before it goes into the README or the CAP draft.

## 1. The hackathon

- **Event:** Stellar Hacks: Full Orbit, "the 2026 Year in Review Hackathon".
  - Sponsor: Stellar Development Foundation (SDF), which funds the prizes.
  - Organizer: the Stellar Hacks team, which runs judging and pays winners.
  - Platform: DoraHacks.
  - Pages:
    - details: https://dorahacks.io/hackathon/2507/detail
    - rules: https://dorahacks.io/hackathon/2507/rules
    - resources: https://dorahacks.io/hackathon/2507/resources
- **Dates (IST, from the portal):** submissions opened 14 Dec 2026 21:30. The deadline is **30 Dec 2026 01:30** (the rules say 29 Dec, "at the deadline shown"). The DoraHacks countdown is the official clock, and late submissions are not accepted. **We submit on 28 Dec.**
- **Prize pool:** $10,000, paid in XLM to the top ten projects:

  | Place | Prize |
  |---|---|
  | 1st | $3,000 |
  | 2nd | $2,000 |
  | 3rd | $1,250 |
  | 4th | $1,000 |
  | 5th | $750 |
  | 6th-10th | $400 each |

  - The XLM amount is the USD value at a public market rate on the day of sending.
  - Each project wins at most one prize.
  - If fewer than ten eligible projects meet the requirements, the remaining prizes are not awarded.
- **Submission requirements:**
  - A public GitHub, GitLab or Bitbucket repository with the full source and a clear README: what it does, who it is for, and how to run it. "If something is unfinished or mocked, say so."
  - Something that runs on Stellar testnet or mainnet, with contract IDs or transaction hashes.
  - A "How to run" section (README or AGENTS.md) with setup steps, environment variables (no secrets) and the one command that starts the demo. A live link also counts. A video is optional.
- **Judging (rules, section 5):**
  - Judges clone, build and run submissions, check the on-chain references, and score out of 100:
    - Working product 30: does it build, run and do what the README says?
    - Innovation 25: is it new for Stellar, or a real twist on a known idea?
    - Market fit 25: who is it for, and would they use it?
    - Code quality 20: would another developer trust it and build on it?
  - Claims the judges can't confirm count as not done. Ties go to the higher working-product score.
  - Only work done during the submission period is scored, and the repository as it stood at the deadline is what gets judged.
- **Disqualifying:**
  - hidden or misleading content meant to influence evaluation;
  - fake or borrowed on-chain evidence;
  - using several accounts;
  - a submission that exposes secrets or private keys, contains malware, or infringes rights.
- **Who can enter:**
  - Age 18 or over.
  - Not in a comprehensively US-sanctioned country or region. India is not one, so Kevin is eligible.
  - Not on sanctions lists, and not living where holding cryptocurrency is illegal.
  - Not SDF staff, Stellar Hacks staff or judges, or their family.
- **Winner verification (rules, section 7):**
  - One payee per project.
  - An identity check by Didit: government photo ID, live selfie, watchlist screening.
  - A Stellar address the payee controls, and tax forms (W-8BEN for non-US persons).
  - All within 14 days of notice, or the prize is forfeited.
  - Winners are responsible for their own taxes.
- **Licence grant:** SDF and the organizer may show, describe and link the submission to promote the hackathon. Submissions are public. Kevin keeps ownership, and the repository keeps whatever licence he picks.
- **The organizers' guidance (details and ideas tabs):**
  - "Already built (a lot)": shielded pools and mixers, x402 paywalls, agent registries and marketplaces, ZK KYC gates, proof-of-reserves demos, and Battleship or poker clones.
  - "A sharp, working 'mild' project beats an unfinished moonshot."
  - Their ideas list includes "Quantum-safe account: a smart account that verifies ML-DSA signatures". Expect several ML-DSA wallets among the entries.
- **Size of the field:** 234 builds and 959 hackers on the afternoon of 16 Dec. The builds list is private.
- **Help:** the Stellar Hacks Telegram group (https://t.me/+xbR70co9lYU1YmQx), the Stellar Dev Discord (https://discord.gg/stellardev), and the hackathon FAQ (https://github.com/briwylde08/stellar-hackathon-faq).

## 2. Versions and tooling (Resources tab)

- **Versions:**
  - Protocol 30 "Bell" on mainnet and testnet.
  - Stellar CLI 30.0.1; Soroban Rust SDK 30.0.0; JavaScript SDK 17.4.0 (Node 22.12 or later).
  - Current list: https://developers.stellar.org/docs/networks/software-versions
- **Protocol 30 upgrade guide:** https://stellar.org/blog/developers/bell-protocol-30-upgrade-guide. It covers muxed contract addresses, ML-DSA verification and millisecond timestamps.
- **Protocol 27 (delegated authentication):**
  - example contract: https://developers.stellar.org/docs/build/smart-contracts/example-contracts/delegate-auth
- **Smart accounts:**
  - OpenZeppelin Contracts for Stellar: https://developers.stellar.org/docs/tools/openzeppelin-contracts
  - Smart account docs: https://docs.openzeppelin.com/stellar-contracts/accounts/smart-account
    - Context rules, signers (delegated, or external through verifier contracts) and policies (external contracts that enforce limits and can keep state).
    - Ships with Ed25519 and WebAuthn verifiers, and with threshold, weighted-threshold and spending-limit policies.
    - v0.8.0 changed the auth digest; pair clients and accounts on the same release.
  - Smart Account Kit (TypeScript client): https://github.com/stellar/smart-account-kit
  - The hackathon page notes that the smart-account client kits are not publicly audited yet.
- **Fees:** OpenZeppelin Relayer (sponsored fees through the Channels service): https://developers.stellar.org/docs/tools/openzeppelin-relayer
- **Testing:** fuzzing and property testing guide: https://developers.stellar.org/docs/build/guides/testing/fuzzing
- **Docs for agents:**
  - https://developers.stellar.org/llms.txt
  - Stellar Skills: https://skills.stellar.org/
  - Raven MCP server: https://raven.stellar.org/mcp. Connecting it changes the Claude configuration, so ask Kevin first.
  - Building with AI: https://developers.stellar.org/docs/build/building-with-ai
- **Prior-work search:** Stellar Ecosystem DB, https://github.com/lumenloop/stellar-ecosystem-db. Not searched yet; do it on 17 Dec.
- **Tools:** Stellar Lab (https://lab.stellar.org) for inspecting transactions and funding testnet accounts. Explorer links: stellar.expert testnet.

## 3. Testnet limits (Stellar Lab, Network limits, testnet selected)

| Limit | Per transaction | Per ledger |
|---|---|---|
| CPU instructions | 400 M | 580 M |
| Memory | 41.9 MB | none stated |
| Footprint keys | 400 | none stated |
| Disk reads | 200 entries / 200 KB | 2000 entries / 400 KB |
| Disk writes | 200 entries / 132.1 KB | 2000 entries / 297 KB |
| Transaction size | 132.1 KB | 864 KB |
| Events + return value | 16.4 KB | none stated |

Other limits:
- Contract Wasm 128 KiB; contract data entry 64 KiB; storage key 250 bytes.
- TTL: persistent entries 7 days on creation, temporary entries 1 hour; the longest extension is 6 months.

Fees, as examples:
- 10,000 CPU instructions cost 3 stroops.
- 1 KB of transaction size costs 203 stroops (bandwidth) plus 2,029 stroops (history).
- 30 days of rent for 1 KB of persistent storage costs about 1.81 M stroops.

Source: https://lab.stellar.org/network-limits

## 4. SDF's quantum plan

- **Introducing the Quantum Preparedness Plan (June 2026):** https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan
- **Stellar's Quantum Preparedness Update (December 2026):** https://stellar.org/blog/foundation-news/stellars-quantum-preparedness-update
- **Stages:**
  1. Live: ML-DSA verification for contract accounts (Protocol 30, CAP-87).
  2. Moved up to Q1 2027: post-quantum signers for classic accounts without changing the address.
  3. Retire Ed25519 for new transactions, with recovery for accounts that don't migrate. SDF names "a zero-knowledge proof of ownership of the secret key" as one option. The design of recovery for dormant accounts is an open community discussion.
- **Safeguards SDF names:** hybrid signing (ML-DSA plus Ed25519), openness to hash-based SLH-DSA, and Thruput (supports ML-DSA-65).
- **New lattice research:** it lowered confidence in lattice cryptography; SDF judges the attack infeasible at Stellar's parameters.
- **Other coverage:** a Phemex news article on Protocol 30 and key rotation in 2027 (secondary source): https://phemex.com/news/article/stellar-deploys-postquantum-signatures-via-protocol-30-plans-key-rotation-without-address-change-in-2027-101820
- **What the CAP index showed when checked:** no Stage 2 post-quantum CAP was listed in the stellar-protocol CAP index on 16 Dec.

## 5. CAPs (from https://github.com/stellar/stellar-protocol/blob/master/core/README.md)

| CAP | Protocol | Title | Status |
|---|---|---|---|
| CAP-0028 | 13 | Clear pre-auth transaction signer on failed transactions | Final |
| CAP-0040 | 19 | Ed25519 signed payload signer for transaction signature disclosure | Final |
| CAP-0043 | n/a | ECDSA signers with P-256 and secp256k1 curves | Draft |
| CAP-0071 (-01, -02) | 27 | Authentication delegation and address-bound Soroban credentials | Final |
| CAP-0072 | n/a | Contract signers for Stellar accounts | Draft |
| CAP-0087 | 30 | Host functions for ML-DSA signature verification | Implemented |
| CAP-0088 | 30 | Millisecond-resolution close times | Implemented |
| CAP-0089 | n/a | Host functions for invoker-less authorization | Draft |
| CAP-0090 | n/a | Custom payload for account contract signatures | Draft |

**CAP-72** (https://github.com/stellar/stellar-protocol/blob/master/core/cap-0072.md; created 2025-09-04 by Dmytro Kozhevin):
- Adds delegated contract signers to G-accounts, managed with `SetOptionsOp`.
- They are usable only inside `SorobanAuthorizationEntry`, not for signing transactions or paying fees.

**Classic signature size:** the classic `Signature` type is `opaque Signature<64>`, so an ML-DSA signature cannot be a classic signature today.

## 6. PoKoS (Ed25519 proof of knowledge of seed)

- **Where:** https://github.com/solana-program/ed25519-pokos-program. Apache-2.0; created 2026-12-09, last pushed 2026-12-14. Paper: https://eprint.iacr.org/2025/1368.
- **Crates:**
  - `prover/` (`ed25519-pokos`): the prover and an off-chain verifier;
  - `interface/`;
  - `program/` (on-chain): a placeholder;
  - `verifier/` (staged no_std verifier): a placeholder.
  - "The program is not audited."
- **Statement:** `(commit_of_seed, public_key, context)`. It proves the derivation from the seed to the Ed25519 public key in zero knowledge.
- **Context binding:** the 32-byte context seeds the Fiat-Shamir transcript. `verify_pokos(&proof, &expected_key, &context)` rejects any other context with `ContextMismatch`.
- **API (README):** `gen_pokos(&seed, context)`, `verify_pokos`, `public_key`, `serialize_proof`, `deserialize_proof`.
- **Settings** (Apple machine; "timings vary"):

  | log blowup | Queries | Proof | Prover peak memory | Proving |
  |---|---|---|---|---|
  | 9 | 10 | ~69 KB | ~2.9 GB | ~1.5 s |
  | 10 (default) | 9 | ~66 KB | ~5.6 GB | ~1.8 s |
  | 12 | 8 | ~62 KB | ~22 GB | ~4.3 s |

  - Every setting reaches 100 bits of conjectured security.
  - Sample run: proving 1,906 ms, verification 79 ms.
  - Its default-settings test needs "about 6 GB".
- **Secret handling:** derived secrets are wiped, but working memory and big integers are not, and it is not constant time. Run proving as a short-lived native process.
- **Toolchain:** the Makefile pins nightly only for format, lint and doc checks; tests run with `--release`.

## 7. Cryptography facts the design relies on

| Fact | Source |
|---|---|
| Ed25519 secret = 32-byte seed; signing number = clamp(SHA-512(seed)[0..32]); public key = number × base point | RFC 8032 |
| Stellar `S...` secrets are the 32-byte seed (strkey) | SEP-23 strkey; gate 3 checks it |
| SLIP-10 allows only hardened derivation for Ed25519; Stellar wallets use `m/44'/148'/x'` | SLIP-0010; SEP-0005 |
| ML-DSA-44/65/87 public keys are 1,312 / 1,952 / 2,592 bytes; signatures are 2,420 / 3,309 / 4,627 bytes | FIPS 204 |
| An SLH-DSA-SHA2-128s signature is 7,856 bytes | FIPS 205 |
| LMS and XMSS are stateful; reusing an index breaks security | RFC 8554; NIST SP 800-208 |
| Hash-to-curve for edwards25519 | RFC 9380 |
| Pairing-based SNARKs (BN254 Groth16, UltraHonk) fall to Shor; seed proofs for post-quantum migration | arXiv 2611.25663 (https://arxiv.org/pdf/2611.25663) |
| Peter Todd's hash-collision bounties (the SHA-1 one claimed in 2017) | **Unverified (memory)**: check before citing |

## 8. Prior art and other entrants (what Lifeboat builds on or differs from)

| Work | What it does | Relation |
|---|---|---|
| Manatee Wallet (@overcat_me), beta | ML-DSA passkeys from 1Password's beta extension; P-256 plus ML-DSA-87 (a payment needs both); a 24-word recovery code that is an ML-DSA key | A pattern we follow; it covers new accounts, not existing ones |
| EGEKEY (@emresensoy) | ESP32-S3 + NXP SE050 hardware wallet; signed Soroban auth with ML-DSA, verified on testnet | Can be a lattice-family signer |
| Perch, `perch-mldsa-verifier` 0.2.0 | An ML-DSA verifier using the host function | Candidate verifier for 6.2; check the licence and interface |
| Tomer Weller (@tomerweller), 9 Dec | ML-DSA smart wallet example in SDF's docs | Reference |
| Aha (theaha.co), $190K proposal to SDF (May 2026) | Noir/UltraHonk on BN254 for recovering passkey smart accounts (g2c) and neftwerk privacy | Pairing-based, so not post-quantum; ours is hash-based and covers classic and dormant accounts. https://theaha.co/sdf-zk-proposal/ |
| DeFiLlama quantum readiness | Chain-level scorecard | Ours is account-level. https://defillama.com/quantum-readiness/stellar |
| SDF Gesserit (Meridian 2026) | 300 agents hacking Core, Horizon, RPC and the SDKs | Context only |
| Other Full Orbit builds seen on X | Sidereal (recurring stablecoin billing), Tollgate (agents pay per call), AgentPit (testing AI-agent payment safety) | No overlap seen |

**What was and wasn't checked:**
- Checked: SDF and Build on Stellar posts on X, X searches for Full Orbit, Stellar Hacks and ML-DSA, and web searches.
- Not checked: the private DoraHacks builds, the Stellar Ecosystem DB, Discord and Telegram.
- So "nobody has built X" is a claim about what we saw, not a fact.

## 9. Market context

- **The hackathon page:** RWA on Stellar grew from about $785 million to more than $5 billion during 2026, and monthly payment volume from $1.8 billion (January) to $18.5 billion (October).
- **RedStone report, via The Defiant:** over $3B in RWA by mid-2026, but only about $2M in RWA-capable lending pools. https://thedefiant.io/news/defi/stellar-rwa-3-billion-defi-tvl-gap-redstone-report
- **Issuer-authorized assets** (`AUTH_REQUIRED`) cannot move to a new address without the issuer, which is why same-address protection matters to institutions. The hackathon page also warns that some assets are allowlisted or have clawback enabled.

## 10. Safe and Squads import (Tier D, D3)

Checked 20 Dec 2026 against the public source files named below. Afterlight reads pasted JSON only; it never calls either network.

**Squads** (Solana multisig, program source `Squads-Protocol/v4`, `programs/squads_multisig_program/src/state/multisig.rs`, https://github.com/Squads-Protocol/v4; account reference https://docs.squads.so/main/development/reference/accounts):

| Fact | Used for |
|---|---|
| `Multisig` fields: `create_key`, `config_authority`, `threshold` (u16), `time_lock` (u32 seconds), `transaction_index`, `stale_transaction_index`, `rent_collector` (optional), `bump`, `members` | The accepted keys (camelCase in the paste format). |
| `Member` is `{key, permissions}`; `Permissions` is `{mask}` | The member shape. |
| Permission bits: Initiate = 1, Vote = 2, Execute = 4; the invariant requires `mask < 8` | The mask range 0 to 7. |
| The threshold is a count of members with Vote and must be between 1 and that count | The threshold rule. |
| `MAX_TIME_LOCK` = 3 months = 7,776,000 seconds | The time-lock limit. |
| `config_authority` defaults to `Pubkey::default()` (autonomous). Any other key makes a "controlled multisig": all config changes (members, threshold) are signed by that authority | The authority rule; the default key is 32 ones in base58. |
| The invariant requires at least one member each with Initiate, Vote and Execute | Why 0 or 1 executors is flagged. |

- Not confirmed from source: that a time lock applies the same way to every transaction kind, how a Squads member cancels a proposal during the lock (a secondary article says cancellation needs the approval threshold; https://guardian.security/blog/squads-multisig-security/), and what spending-limit accounts hold. Afterlight lists these as lost, never as modelled.
- Whether a pasted file matches what a wallet exports was not checked: Squads has no standard export file, so the paste format is Afterlight's.

**Safe** (EVM smart account, https://github.com/safe-global/safe-smart-account, `contracts/Safe.sol` and `contracts/base/ModuleManager.sol`):

| Fact | Used for |
|---|---|
| A Safe keeps a list of owners and a `threshold`, the number of owners that must confirm | Owners and threshold. |
| `enableModule(address)` is called through a Safe transaction; an enabled module calls `execTransactionFromModule(to, value, data, operation)` | A module can act with no owner signatures: non-empty `modules` is critical. |
| Each Safe transaction should carry a different `nonce` to prevent replay (Safe.sol header comment) | `nonce`, kept out of the reading. |
| A fallback handler and a transaction guard are separate settings | `fallbackHandler` and `guard`, flagged as unmodelled. |

- Not confirmed: how a guard address is read from a deployed Safe, and the contract's version string (the `version` key is Afterlight's name for it), so both are taken as typed. The `masterCopy` key means the singleton the Safe delegates to; it is kept out of the reading.
- The zero address in `guard` or `fallbackHandler` is read as "none". That is Afterlight's reading of an unset field, not a sourced statement.
- Safe has no standard export file either. The accepted keys (`owners`, `threshold`, `address`, `nonce`, `version`, `masterCopy`, `modules`, `fallbackHandler`, `guard`) are Afterlight's own paste format, named after Safe's contract getters.
- Owners may be contract accounts (signature checking differs). That is not modelled: every owner is read as one signer.
