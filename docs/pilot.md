# Can a payout operator finish a broken batch?

The intended first users are developers and finance operators responsible for recurring Stellar payouts. The commercial question is whether they need an independently executable payment path enough to prepare their treasury in advance. The team has no verified customer pilot, pricing evidence or external usability results for this release.

## A ten-minute trial

Use disposable Testnet data exclusively. Do not enter employee details, wallet secrets or customer files. A facilitator can observe without taking custody of any device.

1. Ask the participant how they handle a key change halfway through a payout today. Record the existing process before showing Afterlight.
2. Open the [incident](https://afterlight-stellar.afterlight-stellar.workers.dev/incident). Ask the participant to pay Ben while preventing new spending. Let them choose controls independently. Record the first point of hesitation and whether they can explain the remaining budget.
3. Ask them to verify the transfer. Record whether they can find the ledger, identify the fee payer and tell a replay from a live payment.
4. For an optional live trial, save the [standalone relay](../portable/README.md) and create a fresh incident. After freezing, save Ben’s public link. Close the operator tab only if willing to abandon this disposable account. Use a separate profile for the saved file. Check the original row before repeating any uncertain operation.
5. Give the developer a duplicate import in the [registry](../contracts/commitments/README.md). Ask which IDs funded a second time and what would happen if the issuing system changed an ID.
6. Ask which features would stop a pilot, what they already spend resolving interruptions and whether they would try an integration. Record objections verbatim only with permission.

## Record outcomes

Track participants separately from automated runs. Count completion without help, elapsed time, unsuccessful attempts, mistaken beliefs about recovery, requests for integration and willingness to schedule an actual pilot. Report sample size, participant roles, task and assistance. Treat integration requests, signed pilots, paid adoption and anonymous traffic as separate signals.

[Submit optional public feedback](https://github.com/Andrew-Kevin-007/afterlight/issues/new?template=pilot.yml). Private details and security findings do not belong in public issues. Use [SECURITY.md](../SECURITY.md) for confidential reports.
