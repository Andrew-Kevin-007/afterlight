# Day-1 gates

**When:** 17 Dec 2026. Gate 4's verdict is due by the end of 18 Dec.
**Why:** the design depends on numbers and behaviours nobody has measured yet. Measure them before writing the implementation plan, so the plan isn't built on guesses.

**Rules:**
- Spike code lives in `spikes/<gate>/` and is throwaway: no tests needed, never imported by product code. Delete it or label it before the freeze.
- Record every number, with its evidence, in `docs/gates/results.md` (template at the end).
- Then update the design sections each gate decides (listed per gate), commit, and run `superpowers:writing-plans`.
- Anything marked "check" below is my best knowledge as of 16 Dec but was not verified. Confirm it against the current docs before relying on it.

---

## Step 0: setup (Kevin's yes first, once)

Ask Kevin in one line before installing anything, for example: "Install the MSVC build tools, Rust and Stellar CLI 30.0.1, all on D:?" Downloads come only from official sources; give the file name, source and size when asking. Run `Get-PSDrive C` before and after.

1. **MSVC C++ build tools.** Rust on Windows needs the MSVC linker and the Windows SDK, and none is installed (`vswhere` is absent).
   - Use the Visual Studio Build Tools installer with the C++ workload (`Microsoft.VisualStudio.Workload.VCTools --includeRecommended`).
   - Install path: `--installPath D:\Apps\VSBuildTools`.
   - Shared components and download cache: `--path shared=D:\Apps\VSShared --path cache=D:\Apps\VSCache`. These can only be chosen on the machine's first Visual Studio install, and this is the first.
   - Admin rights are needed. Check: the current installer or winget ID (Visual Studio 2026 may be the current major), and how much of the Windows SDK still lands on C:.
   - If Kevin refuses: the GNU toolchain (`stable-x86_64-pc-windows-gnu`) works only for pure-Rust crates. Crates that compile C, such as `ring` (used by HTTPS clients), would fail, so it is not recommended.
2. **Rust, with its homes on D:.**
   - Set user environment variables `RUSTUP_HOME=D:\tools\rust\rustup` and `CARGO_HOME=D:\tools\rust\cargo`, and add `D:\tools\rust\cargo\bin` to the user PATH.
   - Run `rustup-init.exe` from https://rustup.rs: stable, MSVC host.
   - Then `rustup target add wasm32v1-none`. The Soroban SDK targets it; check against SDK 30's docs.
   - Verify: `rustc -V`, `cargo -V`.
3. **Stellar CLI 30.0.1.**
   - Use the prebuilt Windows binary from the official release (`github.com/stellar/stellar-cli/releases`, tag v30.0.1), placed in `D:\tools\stellar\` and added to the user PATH.
   - Or `cargo install --locked stellar-cli --version 30.0.1` (a long compile).
   - Verify: `stellar --version`.
4. **Testnet identity for the spikes:** `stellar keys generate spike --network testnet --fund` (check the flags in 30.0.1).
   - Find where the CLI stores keys. If it is inside the repository (`.stellar/`), it is gitignored already. Never commit it or print it.
5. **Later, not needed for gates 1-3:** `cargo install cargo-llvm-cov cargo-mutants` (into `CARGO_HOME` on D:).
6. **Not needed for gates 1-3:** Docker and WSL. Only gate 4 needs them.

Close heavy applications before gate 3. On 16 Dec the machine had about 5 GB of 16 GB RAM free, and the default PoKoS setting peaks around 5.6 GB.

---

## Gate 1: Soroban costs (about half a day)

**Goal:** real CPU instructions, memory, Wasm size and transaction size for every verification the design needs, against the testnet limits:
- 400 M CPU instructions per transaction;
- 41.9 MB memory;
- 132.1 KB transaction size;
- 128 KiB contract Wasm.

**Method.** A spike workspace `spikes/gate1-costs/` with one tiny contract per measurement, built on `soroban-sdk` 30.0.0.
- In tests, read the budget after each call. Check the SDK 30 API for this; in recent SDKs it is `env.cost_estimate().budget()`, and the CPU and memory figures are printed by its `print()` or read by its accessors.
- On testnet, deploy each contract and invoke it once for real. Record the simulated resources and the transaction hash.

| # | Measurement | How | Pass rule | Decides |
|---|---|---|---|---|
| 1a | ML-DSA-65 verify through the CAP-87 host function (also try 44 and 87) | Read CAP-87 first (https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md) for the function names, message encoding and context string. Find the SDK 30 wrapper. Sign with a client library (candidates: RustCrypto `ml-dsa`, `fips204`) and confirm the host accepts the signature. | The host accepts a client-library signature; CPU < 50 M | 6.1 client library; committee cost (6.6) |
| 1b | Seed check: SHA-512(seed) → clamp → fixed-base scalar multiplication → compare with the public key, in Wasm | `sha2` and `curve25519-dalek`, no_std | CPU < 100 M and the contract fits 128 KiB | 6.6 commit-reveal fallback |
| 1c | Hash family: SLH-DSA-SHA2-128s verify in Wasm, then LMS (SHA-256; pick w and h for about 1,000 signatures) | RustCrypto `slh-dsa`, if it builds for `wasm32v1-none`. For LMS, a crate or a small implementation that calls the SHA-256 host function. | **SLH-DSA if CPU < 200 M** (leaves half the budget for the account logic); else LMS if < 200 M; else the hash family drops to should/stretch and B uses two families | 6.1, 6.2, drill Act III step 2 |
| 1d | PoKoS verifier in Wasm (route R1), **2-hour time box** | Try compiling the `ed25519-pokos` verify path for `wasm32v1-none` (no_std + alloc; its Makefile has `check-no-std-alloc` targets). If it compiles, run it on a real proof. | R1 passes only if CPU < 400 M **and** Wasm ≤ 128 KiB. Between 400 M and about 2 G, note R2 (staged) as feasible later. Otherwise R3 (planned anyway). | 6.6 route |
| 1e | Proof as a transaction argument | Invoke a contract that stores only the SHA-256 of a ~69 KB byte argument (use a real proof from gate 3, or random bytes until then) | Succeeds under 132.1 KB; record the fee | 6.6 R3 step 1 |
| 1f | OpenZeppelin policy visibility | Read the `stellar-accounts` v0.8 policy interface (docs and source). Write a minimal policy that counts authenticated signers per verifier and reads a stub status contract during authorization, and run it in tests. | Both work → OpenZeppelin shape. Otherwise the fallback custom account. | 6.2 shape |
| 1g | Limits recheck | Re-read https://lab.stellar.org/network-limits (testnet) | Record any change | 3 Constraints |

---

## Gate 2: pre-authorized freeze on testnet (2-3 hours)

**Goal:** prove the mechanics of 6.4 on the real testnet, with a transaction hash for every step.

**Tool.** The Stellar CLI's classic transaction commands (`stellar tx new ...`, `stellar tx sign`, `stellar tx send`, `stellar tx hash`; check the subcommands in 30.0.1), or a short Node script on the JavaScript SDK 17.4.0 (Node 26 is installed). Use whichever is quicker; it is a spike.

**Main path:**
1. Fund G with friendbot. Give G a trustline to a test asset and some balance, to show both survive the freeze.
2. **Tx1** (source G): `CreateAccount` T with about 5 XLM (minimum balance plus a fee reserve). Read T's sequence number s.
3. **Build F:**
   - source T, sequence s + 1, a modest fee;
   - operations with operation source G: `SetOptions` with master weight 0, plus one `SetOptions` per other signer to remove it;
   - no upper time bound.
   - Compute `hash(F)` under the testnet passphrase.
4. **Tx2** (source G, signed by G and T):
   - operation source T: `SetOptions` adding signer `preAuthTx = hash(F)` with weight 1, master weight 0, thresholds 1/1/1;
   - operation source G: `SetOptions` adding the same signer with weight ≥ G's high threshold.
5. Make an everyday payment from G. This shows that G's own sequence number does not affect F.
6. **Submit F with no signatures.** Expected:
   - F succeeds;
   - G's master weight is 0 and no weighted signer remains;
   - the trustline and balances are intact;
   - the pre-auth signer is gone from both G and T.
7. Try a payment from G signed with G's old key. Expected: `tx_bad_auth`.

**Variants:**
8. **Fee-bump.** With fresh accounts G2 and T2, submit F2 wrapped in a fee-bump transaction paid by a third account K. Expected: success.
9. **CAP-28.** With fresh G3 and T3, make F3 fail on purpose: include an operation that must fail, such as removing a signer that does not exist, if that fails (check). Expected: F3 fails, and the pre-auth signer is removed from G3 and T3 anyway.

**Pass:** steps 6, 7 and 8 behave as expected.

**If step 6 fails** because a pre-auth signer on G does not count when the transaction source is T:
- Try F sourced from G with sequence `G.seq + 1`. Then any G transaction invalidates F, so the lifeboat would need a refresh after every G transaction.
- Record this, redesign 6.4 accordingly, and tell Kevin plainly. It weakens the feature.

**Decides:** 6.4 as designed or changed.

---

## Gate 3: PoKoS locally (2-3 hours)

1. **Clone** `https://github.com/solana-program/ed25519-pokos-program` to `D:\tools\src\ed25519-pokos-program`, outside the repository. Record the commit hash. Read its LICENSE (Apache-2.0 expected) and `prover/README.md`.
2. **Build** the prover crate in release mode (package `ed25519-pokos`; check the name). Their Makefile pins a nightly toolchain only for format, lint and doc checks, so the prover should build on stable. Record anything it needed.
3. **Run** `gen_pokos` with a fixed seed and a non-zero context, then `verify_pokos`. Round-trip through `serialize_proof` / `deserialize_proof`. Check that a wrong context is rejected (`ContextMismatch`), and so is a wrong public key.
4. **Measure:**
   - proving time, peak memory, proof size and verification time;
   - at log blowup 10 (the default), and at 9 if `ProofSettings` is public API;
   - peak memory on Windows: sample `(Get-Process -Id <pid>).PeakWorkingSet64`.
5. **Stellar keys.**
   - Decode a testnet `S...` secret (strkey) to its 32-byte seed. Derive the public key with `ed25519-dalek` and compare it with PoKoS's `public_key(seed)` and with the decoded `G...` key.
   - Record how `commit_of_seed` is computed and exposed.

**Pass:**
- a proof for a Stellar testnet keypair's seed verifies;
- a wrong context and a wrong key are rejected;
- peak memory is under 6 GB at the default (under 3 GB at log blowup 9);
- the crate can be pinned by git revision in `Cargo.toml`.

**Decides:** the 6.6 prover settings, and the dependency pin.

---

## Gate 4: experimental core (only if Kevin approves installing WSL; verdict by the end of 18 Dec)

**Prerequisites** (each one a system change, so get Kevin's yes):
- Install WSL with an Ubuntu distribution whose virtual disk lives on D:. Check whether this WSL version supports `wsl --install -d Ubuntu --location D:\WSL\Ubuntu`; otherwise use export and import. It needs admin rights and a reboot.
- Cap WSL's memory in `%UserProfile%\.wslconfig` (for example 10 GB) so builds don't starve Windows.

**Steps:**
1. **Search** read-only for an existing CAP-72 prototype: branches and pull requests in `stellar/stellar-core` and `stellar/rs-soroban-env` that mention CAP-72 or contract signers.
2. **Clone and build.** Clone stellar-core with its submodules into the WSL filesystem, install the build dependencies from its `INSTALL.md`, and build. The first build can take 30-60 minutes.
3. **Make a trivial protocol-gated change:** reject Ed25519 signatures after ledger N for accounts not on an exempt list, behind a test configuration flag. Run its unit test.
4. **Run a local network.** Build a local quickstart image with the custom core (check stellar/quickstart's support for custom core builds), start it, and submit one transaction.

**Kill rule:** if all four are not done by the end of 18 Dec, stop and record "gate 4 failed: <reason>". The protocol track stays the CAP draft plus the reference implementation.

**Decides:** 6.13, go or killed.

---

## Results template: `docs/gates/results.md`

```markdown
# Gate results (date, machine, SDK/CLI versions)

| Gate | Measurement | Value | Limit | Verdict | Evidence (tx hash / test name / command) |
|---|---|---|---|---|---|
| 1a | ML-DSA-65 verify | ... CPU, ... mem | 400 M / 41.9 MB | pass/fail | ... |
| ... | | | | | |

## Decisions
- Hash family: SLH-DSA / LMS / cut
- PoKoS route: R1 / R3 (R2 later?)
- lb-account shape: OpenZeppelin plug-in / custom account
- Freeze mechanics (6.4): as designed / changed (how)
- PoKoS settings: log blowup 9 / 10; pinned revision: ...
- Gate 4: go / killed / skipped (why)
```
