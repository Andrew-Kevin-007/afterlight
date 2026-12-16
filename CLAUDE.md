# Lifeboat: agent handoff

Kevin's entry for **Stellar Hacks: Full Orbit** (DoraHacks 2507): post-quantum protection and recovery for the Stellar accounts that already exist.
- **Submit on 28 Dec 2026.** The portal closes on 30 Dec at 01:30 IST.
- **Kevin submits himself.**

## Read first, in this order
1. `docs/superpowers/specs/2026-12-16-lifeboat-design.md`: the approved design (what to build, scope tiers, the drill script, the schedule).
2. `docs/gates/day1-gates.md`: setup and the three gates to run before planning (gate 4 was skipped).
3. `docs/research/facts-and-sources.md`: hackathon rules, versions, testnet limits, prior art, and every source.

`docs/idea-brief.md` is history; it was superseded by the design.

## State at handoff (16 Dec 2026)
- Kevin approved the direction. No product code exists yet, and no gate has run.
- **Not installed:** Rust, the Stellar CLI, the MSVC build tools, Docker, and WSL (only a broken stub is present).
- **Present:** Node 26, Python 3.13 and Git, all on D:.
- The local git repository holds the docs. There is no GitHub remote yet.
- On 16 Dec a fresh reviewer read these docs as a builder would. Its three gaps are fixed in the design:
  - per-run contract deployment (6.11);
  - recovery anchored to the master key (6.5, 6.7);
  - the build and cut order (section 10).
- Gate 4 (the experimental core fork) was skipped on 16 Dec; see design 6.13.
- Kevin's open questions are in section 13 of the design, most important first:
  - the installs (they block every Rust deliverable);
  - solo or teammates (solo is assumed);
  - which GitHub account and repository name (private now, public at submission).

## Order of work
1. Ask Kevin in one line for:
   - the install yes (MSVC build tools, rustup, Stellar CLI 30.0.1, all on D:);
   - the GitHub repository (owner and name, private).

   Install nothing before his yes.
2. Setup: step 0 of the gates file.
3. Gates 1-3.
   - Record the results in `docs/gates/results.md`.
   - Update the design sections each gate decided, then commit.
4. Run `superpowers:writing-plans` on the updated design. The plan goes in `docs/superpowers/plans/`.
5. Build with `superpowers:subagent-driven-development` (or `superpowers:executing-plans`) and `superpowers:test-driven-development`.
   - At most three tracks (design section 11), in worktrees (`superpowers:using-git-worktrees`).
   - Merge daily.
6. Review:
   - the `code-reviewer` agent after each feature;
   - the `security-reviewer` agent before the freeze (keys, recovery, authorization);
   - `superpowers:verification-before-completion` before calling anything done.
7. 26-28 Dec: README and AGENTS.md, evidence, freeze, a fresh-clone run. Kevin makes the repository public and submits.

## Rules that apply here (Kevin's standing rules)
Kevin's global instructions and memory load in every session and apply in full: identity, schedule, calendar hand-off and the vault board. **This file becomes public with the repository, so it holds no personal data.** The rules that matter most here:
- **Replies:** short and plain, one thing at a time. Lead with the answer, then the one thing needed from Kevin. Never paste long agent output.
- **Identity:** commits use Kevin's own git config. Follow the identity rule in his global instructions, and never sign as the Claude login account.
- **Disk:** everything big goes on D: (toolchains, caches, `target/`, images). Run `Get-PSDrive C` before large writes.
- **Needs Kevin's yes, each time:** installs, creating the GitHub repository, pushing, making it public, hosting the live link, CI releases, connecting an MCP server.
  - Kevin fills and submits the DoraHacks form himself.
- **Truthfulness:**
  - Never claim something works without running it. Report failures plainly, with the output.
  - Never state an absence as a fact from a search that found nothing; say what was and wasn't checked.
- **Secrets:** none in git, logs or drill output, testnet keys included. The hackathon rules disqualify exposed private keys. Keys live in `.lifeboat/` or the Stellar CLI's key store, both gitignored.
- **Labels:** every simulated element carries its label, in every output: `[SIMULATED CAPABILITY]`, `[DRILL KEY]`, `[COMMITTEE]`, `[REFERENCE IMPLEMENTATION]`.
- **Judging integrity:** no hidden or misleading content aimed at judges, and only on-chain evidence from our own runs.
- **Commits:** small and logical, after review and tests, in the format `<type>: <description>` (feat, fix, refactor, docs, test, chore, perf, ci).
- **Usage:** Kevin's weekly Claude usage is limited, so:
  - at most three parallel tracks;
  - builders run on Sonnet;
  - Opus only for crypto-critical design and review (context binding, the succession state machine, the freeze);
  - documentation and code exploration on Haiku.
- **Before the repository goes public:** check every file and the commit history for personal data (email addresses, schedules, private paths) and for secrets.

## Agents worth using (Kevin's roster; pick only what fits)
- `edith`: splits the work into the three tracks, defines the interfaces between contracts, CLI and prover, runs worktree orchestration and integration.
- `cyborg`: hands-on building and debugging within one track.
- `code-reviewer` and `security-reviewer`: as above.

## Stellar references for agents
- **Versions:** Protocol 30; CLI 30.0.1; `soroban-sdk` 30.0.0; JS SDK 17.4.0; OpenZeppelin `stellar-accounts` v0.8.x.
- **Docs:** https://developers.stellar.org/llms.txt and Stellar Skills (https://skills.stellar.org/).
- **Explorer:** https://stellar.expert/explorer/testnet

## Definition of done for the submission
- From a fresh clone, `cargo run --release -p lb-cli -- drill --network testnet` runs all three acts.
  - Every on-chain step prints a transaction hash.
  - Every simulated step is labelled.
- **README:**
  - what it does and who it is for;
  - a "How to run" section (setup, environment variables with no secrets, the one command);
  - contract IDs and evidence hashes;
  - what is simulated or unfinished, the trust assumptions (the committee) and the limitations (silent attackers; frozen accounts wait for protocol recovery).
- **Checks:**
  - tests green, with at least 80% line coverage on the Rust crates;
  - mutation testing run on the policy and succession logic;
  - a clean secret scan;
  - security review done and fixes applied.
