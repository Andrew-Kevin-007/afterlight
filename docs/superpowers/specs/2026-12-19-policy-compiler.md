# Policy compiler design

Afterlight today answers one scenario at a time. The compiler answers every scenario for a signer layout, then proposes the smallest safe fix.

## Model
- Input: a snapshot (`web/scenarios.mjs`) and a device assignment (`web/policy.mjs`). Keys on one device fail together.
- One oracle: every verdict calls `assess()`. It applies the 20-signature cap, treats threshold 0 as 1 and drops zero-weight keys. The compiler has no second arithmetic path.
- Hash, pre-authorized and signed-payload signers are only counted (`other`). Output states they are not modelled and never calls an account safe.

## Two monotone questions
- Lockout: which device sets, if lost, leave the team unable to pay (medium) or replace a key (high)?
- Attack: which device sets, if exposed, let an attacker pay or replace a key?
Lockout grows with the lost set. Attack grows with the exposed set. Compute minimal sets over 2^devices subsets with superset pruning. No joint lost/exposed/available enumeration. Above 12 devices return `{tooLarge:true}`, and suggest fixes for at most 8. The UI runs both in a Web Worker so the page never freezes.

## Outputs
- Minimal lockout sets and minimal attack sets, per action.
- Single points of failure: one device whose loss locks out, or whose theft attacks.
- Survival number: how many devices can be lost while the team still pays and replaces a key. Attack number: fewest devices an attacker needs.
- Proof of impossibility: the existing `windowFor` window empty means no threshold works for this layout.

## Exposed versus leaked
`evaluate()` models exposed as stolen: the team also loses the device. A leaked key (team keeps its copy) is a race the team can win by removing the key. The compiler uses the stolen model only and copy says "stolen or exposed". No claim about leaks.

## Fixes
Candidates, ranked by number of changes then total change size: raise or lower a threshold, change one weight, move a key to a new device, add a signer on a new device. A candidate is valid only if:
1. it is a legal Stellar configuration (weights 1 to 255, thresholds 0 to 255, at most 20 extra signers);
2. the currently available keys can sign it at the high threshold;
3. it introduces no new single-device lockout and no new attack set smaller than before;
4. the same engine reports it removes the targeted weakness;
5. every action reachable before stays reachable, and the keys the team holds now can still pay if they could before;
6. the payment threshold never rises above the key-change threshold, because whoever meets the high threshold can add a signer and then pay.
Property tests assert 1 to 3 on seeded random layouts against a brute-force reference.

## Not in this phase
Unsigned XDR (Phase 3, proved on testnet first), account state beyond signers (Phase 4), monitoring and organisation graph (roadmap).
