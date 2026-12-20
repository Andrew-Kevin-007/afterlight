# Afterlight SDK and CLI

`drill/afterlight-sdk.mjs` (API version 1) lets a wallet or a script ask the same questions the review workspace asks: is this signer layout safe against loss and theft, and would this change make it worse. It is one file in this repository. It is not published to npm, there is no hosted API, and it needs no server.

Every verdict comes from `compile()`, `assess()` or the firewall check in `web/`. The SDK validates input, calls them and maps the result. It models classic Stellar signing rules only. The smart-account, SEP-30, key-custody and agent models are not part of this SDK. They run in the review workspace and are labelled `[SIMULATED CAPABILITY]`.

## What the SDK never does
- It does not sign. It builds an unsigned envelope and nothing else.
- It does not send a transaction.
- It does not fetch. Records come in as arguments. The only network read is the CLI's single Horizon request.
- It does not store anything, and it holds no keys.
- It does not price anything. Amounts and values never appear.

Tests pin this: the source text is searched for those calls, the import list is fixed, and every export is run with `fetch`, signing and sending replaced by spies that count any call.

## Inputs
- `account`: a baseline from `fromHorizon()` or a saved v1 or v2 baseline. A bare classic snapshot (`address`, `keys`, `other`, `limits`) also works for `check`, `simulate`, `fix`, `firewall` and `guardSignerChange`.
- `devices`: one device number per active signer, from `0` to `n - 1`. The order is the order of `assess(account).signers`: weight descending, then key ascending. Keys that share a number are one failure domain.
- `org`: an organisation record (`afterlight-org`), which gives separate loss and theft domains.
- `availableKeys`: the public keys the team can sign with now.

All of these are self-reported by the caller. The SDK cannot see where a key lives.

Every function checks its input and throws an `Error` with `code: 'invalid-input'` when it refuses it. A defect (a `TypeError`, `RangeError` and the like, in this code or in the Stellar SDK you passed) throws `code: 'internal-error'` instead, with the original error as `cause`. Treat `internal-error` as a bug to report, not as a request to ask the user again.

## API
| Export | Does |
|---|---|
| `apiVersion` | `1`. |
| `fromHorizon(record, {network, observed})` | Turns a Horizon account record into a v2 baseline: settings and trustline identities, no balances. `network` is `test` or `public`, `observed` an ISO time. |
| `check(account, {devices?, org?})` | Returns an `afterlight-assurance` summary built from `compile()`. With neither option every key is assumed to sit on its own device, and an info finding says so. |
| `simulate(account, devices?, lost?)` | Returns `{structure, scenario}`: the full `compile()` result, and `assess(account, lost)` when `lost` lists unavailable keys. |
| `fix(account, devices, availableKeys, keys?)` | Returns ranked repairs, each `{fix, plan, placeholders}`. A repair that adds a signer needs real keys: pass `keys` (one G address per added signer, in order). Without them `plan` is `null` and `placeholders` lists what is missing. Nothing is built. |
| `prepare(plan, source, sdk)` | Returns `{xdr, uri, preview}`: the unsigned envelope, a SEP-7 link and a preview decoded from the envelope. `source` is `{address, sequence, network, fee?}`. The Stellar SDK must be passed as `sdk`; it is never taken from `globalThis`. The SDK you pass is trusted: it builds the envelope, and the preview is decoded with that SDK's `Transaction` class from the raw envelope. Pass the library you ship, not one a page supplies. |
| `firewall(before, after, devices, availableKeys)` | Judges a proposed layout against the current one: `allow`, `warn` or `block`, with reasons. |
| `guardSignerChange({account, after?, envelope?, sdk?, network, devices?, availableKeys})` | The embed function. Give the proposed layout as `after`, or a pasted `envelope`. For an envelope pass the Stellar SDK as `sdk`; without it the guard falls back to `globalThis.StellarSdk`, which is only as trustworthy as the page that sets it. `availableKeys` must list the keys the user really holds; an empty list is refused. Returns `{verdict, reasons, placed, operations, showPrompt}`. |
| `drift(baseline, current, devices?)` | Compares two baselines of one account and returns the drift report. |
| `await evidence(input)`, `await verifyEvidence(report)` | Both return Promises. `evidence` resolves to the exportable report; `verifyEvidence` resolves to `true` when the hash matches the content. A Promise is truthy, so `if (verifyEvidence(r))` passes for any input: always `await` it. The hash shows the file is unchanged, not who made it. |
| `exitCode(severity)` | Process exit code for a severity: 0 for none or info, 2 medium, 3 high, 4 critical. |

### Severity in `check()`
A fixed mapping over `compile()`:
- critical: an action no key set can reach, or one stolen device that can change keys.
- high: one stolen device that can make payments, or one lost device that stops key changes.
- medium: one lost device that stops payments, signers of kinds the model cannot judge, or more than 12 devices (single points were not checked).
- info otherwise.

## Check before a signer change
This is the flow for a wallet that receives a signer-change transaction to sign.

0. Pass the Stellar SDK you ship as `sdk`; do not rely on `globalThis.StellarSdk`.
1. Read the account (with the wallet's own Horizon client) and build a baseline with `fromHorizon(record, {network, observed})`. Keep it for the session.
2. When the user pastes or opens a change, call `guardSignerChange({account, envelope, network, devices, availableKeys})`.
3. Show the reasons to the user.
4. If the call throws (a malformed envelope, a missing Stellar library, a network mismatch, an invalid account), show no signing prompt. A wallet that catches the error and shows the prompt anyway fails open. `availableKeys` is the list of keys the user really holds; the "keys you hold lose authority" check is only as good as that list.
5. If `showPrompt` is `false` (verdict `block`), do not show a signing prompt. A `warn` is a decision for the user, with the reasons in front of them. An `allow` carries no reason; it is not a statement that the change is safe.
6. Operations the model cannot judge (a home domain, flags, another account's operations) raise an `allow` to at least `warn` and appear in `operations` with `judged: false`.

`examples/check-before-signer-change.mjs` runs this offline on `drill/fixtures/drift/account.json`:

```
node examples/check-before-signer-change.mjs
```

## Command line
```
node drill/afterlight.mjs check (--account G... --network test|public | --file baseline.json)
  [--devices 0,0,1] [--org org.json] [--json]
```
The exit code is only a gate when the layout is known: with neither `--devices` nor `--org` every key is assumed to sit on its own device (an info finding says so) and shared devices are invisible, so a layout that `--org` rates high can still exit 0. Pass one of them in CI.

`--account` makes one Horizon read through the same code as `drill/watch.mjs`. `--file` reads a saved baseline and makes no request. The command writes nothing and sends nothing.

| Exit code | Meaning |
|---|---|
| 0 | No findings, or info only |
| 2 | Medium |
| 3 | High |
| 4 | Critical |
| 1 | Bad arguments, including a `--devices` list that does not match the account's signers |
| 5 | The account could not be checked (file unreadable or invalid, Horizon unreachable or invalid) |

## Limits
- It models classic accounts: Ed25519 signers, weights and thresholds. Hash, pre-authorized and signed-payload signers are counted but not modelled.
- Device and organisation maps are typed by the caller. A wrong map gives a wrong answer.
- It does not look at what a signed transaction would do beyond signer and threshold changes.
