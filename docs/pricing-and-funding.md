# Pricing and funding hypothesis

**Status: untested.** Nobody has been asked to pay for Afterlight. There are no customers, no pilot, no revenue and no signed letter of intent. Everything below is a hypothesis from the Afterlight master document, a private research file that is not part of this repository. Section references are to that document ("master doc, Part 6 section 5"). Where it says a number is an estimate, so does this file. Its own advice is to validate with interviews and not publish pricing until willingness to pay is tested (Part 7 section 2, "Pricing hypothesis to test").

## Positioning

Vaults hold the money. Afterlight proves the team can survive losing, leaking or replacing a signer, and generates the fix before it has to (master doc, Part 3 "Positioning line" and Part 7 "Core promise").

Afterlight is not another multisig vault, wallet or custodian. It is non-custodial: it holds no keys, signs nothing and produces unsigned remediation for the team's own wallet (master doc, Part 3 "Core conclusion", Part 7 "Executive conclusion"). That is what the repository does today: the engine, the unsigned fixes and the evidence report exist as software. The monitoring product around them does not.

## Wedge market

Stellar-native teams holding a meaningful stablecoin or XLM treasury, too self-custody minded or too small for Fireblocks-style custody, too serious for spreadsheet multisig. First users named in the master doc: protocol treasuries, grant programs, anchors, payment startups, DAO-like teams and Stellar Community Fund (SCF) grantees (Part 3, "Wedge market"). Master doc, Part 6 section 9 ranks them ("Best customer to chase first"): first a Stellar anchor or payment operator with a named operations owner and compliance pressure, second a protocol treasury above USD 1 million with signer-rotation pain, third a grant program that can subsidise many teams.

The master doc also states what not to claim: a total market from payment volume, a count of multisig accounts without data, loss-prevention savings without an incident base rate, or anchor willingness to pay without interviews (Part 4 section 8).

## Pricing hypothesis

| Tier | Price in the master doc | What it includes in the master doc | Source |
| --- | --- | --- | --- |
| Free | Free | Public account check, practice simulator, one freeze drill report, self-assessment checklist. Goal: distribution and goodwill. | Part 6 section 5 |
| Team | USD 199 to 499 per month | Up to 3 monitored accounts, drift alerts, quarterly drill and attestation, remediation plan with unsigned transactions, audit evidence report. | Part 6 section 5 |
| Treasury / Anchor | USD 999 to 2,999 per month | Up to 10 accounts, pre-signing policy checks, remediation XDR, auditor evidence pack, Slack, Discord, PagerDuty or webhook alerts, priority support. | Part 6 section 5 |
| Enterprise | USD 36,000 to 100,000+ per year | Multi-account and multi-chain, API and SDK, custom policies, incident rehearsal programme, dedicated support. | Part 6 section 5 |
| One-off readiness review | USD 2,500 to 10,000 | A productised review, not an accredited audit. | Part 6 section 5 |
| Incident drill facilitation | USD 5,000 to 25,000, by scope | A facilitated drill. | Part 6 section 5 |

The same document gives a lower, earlier hypothesis for small teams: USD 99 to 299 per monitored treasury account per month, and USD 1,500 to 5,000 per quarterly readiness report for foundations, anchors and larger treasuries (Part 7 section 2, "Pricing hypothesis to test"). Part 6 section 9 proposes a third set for a first price test: USD 2,500 readiness review, USD 299 a month Team, USD 1,499 a month Treasury/Anchor, enterprise custom from USD 36,000 a year. The ranges disagree. Which one holds is a question for interviews.

Principles stated in the master doc (Part 6 section 5): charge per organisation or account monitored, not per signer; no basis points on treasury balances; 10 to 20 percent annual-billing discount; a subsidised tier for ecosystem grantees where a program or sponsor pays.

First paid offer suggested by the master doc (Part 6 section 7): a fixed-scope Treasury Readiness Review plus 90 days of monitoring, converting to a subscription once drift alerts and quarterly drills have shown value.

### What exists in the repository against each tier

- **Free tier.** Built: account check, practice simulator, recorded freeze drill, evidence export. These run in the browser with no account.
- **Paid tiers.** Not built: hosted continuous monitoring, alert delivery as a service, accounts and billing. The repository has a one-shot drift CLI (`drill/watch.mjs`) that an operator runs from their own cron, the SDK and CLI, and the unsigned fix generator. These are the components such a tier would be made from.
- **Enterprise and multi-chain.** Not built. Safe and Squads import exist as read-only models labelled `[SIMULATED CAPABILITY]`.

### Market sizing in the master doc

The master doc states these as estimates, bottom-up, with no top-down market report relied upon (Part 6 section 6). They are assumptions, not findings.

- Stellar-first TAM: USD 8M to 26M a year, from 800 to 1,500 organisations at a blended USD 10,000 to 17,000.
- Stellar-first SAM: USD 3M to 9M, from 300 to 600 reachable organisations.
- Stellar-first SOM over 2 to 3 years: USD 150,000 to 900,000 a year from 20 to 60 paying organisations, "plus possible grant revenue".
- Sensitivity noted there: if pricing collapses to USD 49 to 199 a month, the Stellar TAM falls below USD 3M and the business would need grants or API volume.

The doc itself says a Stellar-only business is niche and that venture-scale revenue would need a multi-chain product or becoming embedded infrastructure (Part 6 section 9, Part 7 section 5).

## Funding route

The master doc (Part 7 section 1) orders the options as follows. Amounts are the program ceilings it quotes from public pages, not amounts Afterlight has applied for or been promised. The doc marks several of them as needing verification on the official page before external use.

1. **Hackathon proof and public demo.** Stellar Hacks: Full Orbit. The master doc cites a secondary listing (USD 10,000 prize pool, judged on working product 30, innovation 25, market fit 25, code quality 20) and says to verify the official page before relying on it. The team submits it themselves.
2. **Stellar Community Fund Instawards**, ambassador-led early awards up to USD 15,000 per project over a project's lifetime, for validation work such as a hosted demo, user interviews and a first partner pilot. Eligibility and local chapter availability vary and must be verified.
3. **SCF Build Award.** Up to USD 150,000 in XLM. The Open Track fits a new security primitive. The Integration Track fits an anchored wallet, vault, SEP-30 or smart-account integration, with small budgets of USD 25,000 to 50,000, medium USD 50,000 to 100,000 and large USD 100,000 to 150,000 in a secondary guide. Tranches are 10 percent on award, 20 percent at MVP, 30 percent at testnet readiness and 40 percent at verified mainnet launch (SCF 7.0, via the master doc). The doc advises committing to measurable mainnet usage: monitored accounts, completed drills, remediation transactions generated and signed, partner integrations, audit reports exported. It also notes that referrals mattered in a recent round (24 of 38 awarded projects).
4. **Soroban Audit Bank**, after an SCF award and only if Afterlight ships Soroban contracts holding value. The doc states an initial co-pay of 5 percent, refundable if findings are fixed in time. The recovery contract in this repository is a testnet reference, not a mainnet contract.
5. **Later and conditional.** Matching Fund (SDF matches a lead investor, up to USD 500,000), marketing grants (up to USD 500,000) and an academic research grant (up to USD 150,000, only with an institution and principal investigator). The doc says these need mainnet usage and revenue or a lead investor first.

The master doc also records that grant availability is not market validation: reviewers will ask who uses it and who asked for it (Part 4 section 6).

### Partnerships

From master doc Part 7 section 2, "Partnership paths". None has been contacted.

- **Wallets** (Freighter or Varial, LOBSTR, xBull, Albedo through the Stellar Wallets Kit): a pre-signing warning using the SDK's `guardSignerChange`, and SEP-7 links for fixes.
- **Vaults and treasury tools** (Orion Safe, Smart Treasury, MultiClique, Refractor-style signature collection): "we make your vault safer to adopt", a readiness check at deployment.
- **Recovery partners** (SEP-30 server operators): test that recovery signer weights actually recover the account.
- **Audit partners** (Soroban Audit Bank firms and independent reviewers): the evidence report as an input to an operational-security review, not a replacement for a code audit.
- **Channel to start with:** the SCF grantee community, because every funded treasury needs signer safety before its mainnet tranche (Part 7 section 2, "Channels").

## What would change these numbers

The master doc's validation plan (Part 7 section 6, 30/60/90 days) starts with 8 to 12 interviews with SCF grantees, Stellar developers, treasury operators and anchor or payment builders, asking for signer-incident stories before pitching. The post-event plan in [product-plan.md](product-plan.md) adds a target of three teams repeating a review within 30 days and two naming a buyer for a paid pilot. Until those happen, every price and market figure above is an assumption.
