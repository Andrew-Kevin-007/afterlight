# Afterlight • Live handover and Lifeboat

Read this after the [original plan](2026-12-17-afterlight.md) and before starting work. It supersedes the dashboard as the entry point. Keep the [original design](../specs/2026-12-16-lifeboat-design.md), the recorded exercise and the Gate 4 experiment distinct. Do not overwrite untracked research. The public experience is a real operation on Stellar Testnet. Every assertion needs an observable result.

## The question

A payment operator learns someone copied their signing key. Can they disable that key and still pay from the same account? A visitor should be able to explain the difference between a valid signature and permission to spend. They should also be able to check the answer in the ledger.

## Three levels of explanation

1. Show the outcome in everyday words. Keep the account address visible across the change.
2. Show the mechanism beside it. One key loses its weight and the other gains it. A payment needs one unit of weight in this particular setup.
3. Give the visitor the underlying evidence. Include the exact preauthorized hash, the submitted transaction, the ledger, the signer identities and the network's reason for refusal. Distinguish a submission response from an included transaction.

Use white space, near-black type, illustration in ink and yellow, clear actions and native controls. Keep the landing page light. Put the active operation on a single page. No tutorial overlays, placeholder media, animated fake progress, default sample accounts or replay after a failed network call.

## Lane A • classic account handover

```text
 /                         /demo or /demo#challenge
 public address read       disposable account and bounded amount
       |                           |
 inspect()                     demo.js  -> receipt + network cross-check
       |                           |
       +---- Horizon         handover.mjs -> pinned SDK -> Friendbot + Horizon
```

Only the public address reader accepts external addresses. The runner never accepts a source, recipient, network, arbitrary envelope or secret from a visitor. Both modes run identical code. The challenge changes the amount and starts a new run. Before consent there must be no account creation or network writes. Generate ephemeral, distinct signing roles in memory. Reloading abandons them. Never transfer anything of value to these accounts.

| Transition | Evidence needed to advance | Fail closed on |
| --- | --- | --- |
| Create and arm | Fresh account, trigger and preauthorization for the exact signer replacement | Unfunded, missing signer or wrong sequence |
| First payment | Included payment to the run's recipient signed by the original key | Mismatched transaction or amount |
| Switch | Committed hash matches the included change. Original weight zero, replacement one, same address | Unexpected signer, stale state, fee or reserve issue |
| Try original | Fresh payment with sufficient funds and an authorization-specific refusal | Another failure, timeout or success |
| Pay again | Successful payment by replacement from that same address | Missing confirmation or unexpected balances |

The separate trigger supplies the sequence. A signed payload gates the preauthorized change so an observer cannot fire it from its hash alone. The original signer can act first, including removing the preauthorization. Failed operations can consume it. Stop on ambiguity, never resubmit automatically. This path demonstrates classic Ed25519 rotation with advance preparation. It cannot protect against compromise of the whole device, both keys or the signing algorithm. A single browser is a convenience for disposable accounts only.

## Lane B • post-quantum recovery

Keep this separate until the entire path is proven. Gate 4 uses a signed pull and a distinct asset allowance. The proposed v2 hash-trigger design is a different protocol. Never label a classic key switch, a committee receipt or an ML-DSA enrollment as a recovered balance.

1. Build the isolated Gate 4 contract from its locked source. Record its Wasm digest. Use disposable accounts and native XLM only. Never output secrets. Use a separate funded payer.
2. Prove control payment, actual freeze, old-key authorization refusal with money available, bounded transfer through the Stellar Asset Contract, ML-DSA claim and subsequent payment. Reconcile reserves, fees and each balance delta. Inspect both source and destination.
3. Before browser integration, review the exact contract and pin its digest. Prove enrollment key possession, asset restriction, allowance expiry, replay refusal, wrong key and destination refusal, and the ability to resume after a partially executed incident. A shared reveal cannot make two transactions atomic.
4. Replace any plaintext backup proposal. User-controlled wallets require an independently held recovery credential, tested restore, network allowlist and explicit consent before any irreversible operation. Keep the current runner disposable until this exists. Validate browser support on real hardware before making compatibility claims.
5. Offer a separate live recovery journey once complete. Identify eligible assets, exclusions and deadlines. Explain that the original address may remain frozen, issuer restrictions still apply, and the final destination needs its own protection.

## Ownership and acceptance

Codex owns protocol decisions, shared interfaces, safety checks, integration, communication and final review. Claude Code can take independent receipt verification, transport hardening, wallet compatibility, failure testing and clean deployment checks in a separate worktree. Coordinate filenames before coding. Do not modify the recovery mechanism or presentation incidentally. Keep STARK research separate.

At every handoff record what changed, exact commands, public evidence, failures and the next unproved assumption. Read the actual diff before accepting another model's summary. Run Node tests, static build, browser tests, release checks, Rust formatting, clippy, workspace tests and coverage. Check both routes at phone and desktop widths, keyboard and reduced motion. Verify a clean run with a new amount, compare transaction details and watch for secrets. A passing unit test cannot substitute for live evidence. Follow AGENTS.md for installations, commits, publication and review.

## Handoff on 22 December

Both paths ran in Edge on Testnet. The classic run at ledgers 6377414 through 6377417 paid 2.75 XLM on either side of the signer switch. A separate browser Lifeboat run produced ten included transactions and two authorization refusals. See the README for the independent Node evidence.

The landing page embeds the real console from web/console.html. It displays completed receipts and can query Horizon. Keep the live buttons distinct from completed evidence. Do not reintroduce the decorative key images, dashboard tour or speculative modules to these routes.

Next review priorities are independent device custody, restoration after interruptions, contract lifetime and browser compatibility. Keep the two disposable flows isolated from any user wallet. Inspect changes in the browser and compare the ledger before signing off. No mainnet approval or website publication is implied.
