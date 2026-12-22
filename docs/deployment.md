# Publishing Afterlight

## Public architecture

The public app has nine HTML routes. The Cloudflare Worker serves the wallet API on the same origin. A static-only build runs the Testnet exercises without authentication. The Mainnet wallet review requires the Worker and D1. Only disposable Testnet accounts can submit transactions. Connected wallets sign a login message only.

### Wallet service

Use the installed cf CLI. The database binding in `cloudflare.config.ts` points to the project database. For a fresh environment create an empty D1 database, update the binding and apply `service/schema.sql` using `cf d1 raw`. Build from the repository root in PowerShell after installing the existing drill dependencies.

```powershell
$env:CF_MODULES = (npm.cmd root -g)
node drill/build-site.mjs
node scripts/worker-build.mjs
cf.cmd deploy --prebuilt --dry-run
```

For an authorized release run `cf.cmd deploy --prebuilt`. Verify the HTTPS origin, CSP, sign-in, address binding, review and logout. The isolated CLI build uses the config and build-output packages supplied with cf 1.1.0.

The server issues a 90-second single-use challenge bound to a secure cookie and verifies the Stellar signed message with Ed25519. Successful login rotates the cookie and opens a 15-minute address-scoped session. Logout deletes the session. Expired entries become unusable immediately and are cleaned up on subsequent challenges. A per-minute IP hash limits writes. Successful reviews only contribute to `/api/usage` after explicit opt-in. The counter records a deterministic wallet hash, dates and review count. Hashes of public addresses are linkable. These numbers measure wallet activity and cannot establish unique human users.

| Capability | Where it runs | What leaves the browser |
| --- | --- | --- |
| Shared limit at `/protect` | Browser, proof worker and Testnet contracts | Friendbot request, public reads, signed transactions, exercised permissions and a proof bound to the replacement key |
| Live key handover at `/demo` | Browser with ephemeral keys | Friendbot funding request, public account reads and signed classic Testnet transactions |
| Verify address key | Browser and Varial extension | Origin-bound SEP-53 challenge to the wallet, then a public account lookup on success |
| Rehearse signer rules | Browser | Fresh testnet keys, numeric policy and signed testnet operations |
| Check signer weights | Browser | Selected public address to the selected Horizon network |
| New drill | Browser | Temporary public keys, Friendbot request, signed testnet envelopes |
| Check receipts | Browser | Included transaction hashes to Testnet RPC or Horizon |
| Browse example | Browser | Static asset and report requests |
| Full ML-DSA and seed proof exercise | Local CLI and loopback server | Public testnet transactions via the native workflow |

The 1,000-key challenge and the classic handover keep the same address. The challenge needs WebCrypto ML-DSA-65, a module worker, WebAssembly and Testnet RPC. Serve `/pokos_web.wasm` as `application/wasm` and preserve the generated content security policy. The worker checks the prover hash. Submissions use pinned Testnet contract identifiers. History and contract data can expire after a reset. The separate Lifeboat experiment uses ML-DSA-65 to recover a bounded amount at a new address. Verify each flow on the deployed origin before publishing an availability claim.

The older freeze exercise uses a separate temporary trigger key. It demonstrates
containment. It does not reproduce the full registry-bound trigger or verify
the native seed proof. Testnet funds remain locked. Recovery delegation is
a reference model. No mainnet transaction signing, seed import or money custody is offered.

## Build

Use a fresh checkout with Node.js 26 and npm. From the repository root run

```sh
npm ci --prefix drill --ignore-scripts --no-audit --no-fund
node drill/build-site.mjs
```

Publish only **web/dist** at the origin root over HTTPS. Use the two commands
above as one build command joined with `&&`, as `vercel.json` does. The output includes the SDK,
fonts and art, nine HTML routes, the prover, public example JSON, licenses and a Pages
headers file. Vercel settings are in `vercel.json`. No framework preset,
SPA fallback, secrets or environment variables are needed. Keep deployment
artifacts clean by building in a fresh working tree. Never publish the
repository root, `out/`, `target/`, source checkout or the local Node service.

## Deploy to Vercel

The site is static. `vercel.json` already holds the build command
(`npm ci --prefix drill --ignore-scripts --no-audit --no-fund && node drill/build-site.mjs`),
the output directory (`web/dist`) and the seven security headers, which match the
`_headers` file the build writes for hosts that read that format. Nothing is
deployed by the repository itself. The maintainer runs these steps, because creating the
project, linking it and exposing a URL each need his decision.

1. **Build and test first, from a clean checkout of the commit to ship.**
   ```sh
   npm ci --prefix drill --ignore-scripts --no-audit --no-fund
   node --test drill/*.test.mjs
   node drill/acceptance.mjs
   node drill/build-site.mjs
   node drill/release-check.mjs
   ```
   The last command serves `web/dist` on loopback and prints
   `Verified 7 routes and N assets ...` when it passes. The asset count changes
   when files are added.
2. **Create the project** in the Vercel dashboard (import the GitHub repository)
   or with the CLI. Set the framework preset to Other, leave the build command
   and output directory as `vercel.json` gives them, and add no environment
   variable. Choose a Node.js version in the project settings that your account
   offers; the repository is developed on Node 26. This has not been tried on
   Vercel, so read the first build log.
3. **Preview before production.** With the CLI, from the repository root:
   ```sh
   npx vercel        # preview deployment, prints https://<preview>.vercel.app
   npx vercel --prod # production, only after the checks below pass
   ```
   `npx` downloads the CLI the first time. Do not commit the `.vercel/` folder
   that the CLI creates; it is not in `.gitignore`.
4. **Check the deployed origin.** Use the exact HTTPS origin, with no path,
   query or credentials:
   ```sh
   node drill/release-check.mjs https://<origin>
   ```
   It compares every route and asset with a fresh in-memory build, the seven
   response headers on HTML, media types, video seeking and 404 handling. A
   preview that sits behind Vercel's sign-in wall fails this check. Turn
   deployment protection off for the preview you test or use the production
   origin.
5. Work through [Acceptance checks](#acceptance-checks) and
   [Wallet and operator sign-off](#wallet-and-operator-sign-off) on that origin.
   Revert to the previous deployment if any check fails.

The repository stays private until the maintainer decides otherwise. A Vercel deployment
is public to anyone with the URL, so deploy only a build that has passed the
steps above and contains no personal data.

## Deploy to Cloudflare

An alternative to Vercel, also untried. The build already writes a `_headers`
file with the same seven headers, which Cloudflare reads for static assets, so
no code or config change is needed. Nothing is deployed by the repository
itself; the maintainer runs these steps.

1. **Build and test first**, with the same five commands as step 1 under
   [Deploy to Vercel](#deploy-to-vercel).
2. **Create the project** in the Cloudflare dashboard (Workers & Pages, connect
   the GitHub repository) or deploy the built folder with the CLI:
   ```sh
   npx wrangler pages deploy web/dist --project-name <name>
   ```
   Dashboard settings: build command
   `npm ci --prefix drill --ignore-scripts --no-audit --no-fund && node drill/build-site.mjs`,
   output directory `web/dist`, environment variable `NODE_VERSION` set to a
   Node version the build image offers (the repository is developed on Node 26;
   read the first build log), and no other variable or secret.
3. **Check the deployed origin** with `node drill/release-check.mjs https://<origin>`.
   If Cloudflare adds its own headers or rewrites a route, the check names the
   difference. Cloudflare serves `/review` from `review/index.html` without a
   redirect to a trailing slash; confirm the check agrees.
4. Work through the acceptance and sign-off sections on that origin, and keep
   the previous deployment to roll back to.

Do not commit the `.wrangler/` folder the CLI creates.

## Verify the release

From the same checkout as the build, run these offline checks.

```sh
node --test drill/*.test.mjs
node drill/acceptance.mjs
node drill/release-check.mjs
node scripts/browser-test.mjs
```

The release checker starts a loopback server and compares every public route and
asset against a fresh in-memory build. It checks both directory URL forms,
the seven configured response headers on HTML, media types, video seeking and
missing-page handling. A response fails if it stalls for 30 seconds or
arrives slower than 16 kB/s. The browser suite uses network fixtures and a simulated
wallet bridge with real disposable message signatures. Set `AFTERLIGHT_BROWSER`
to a local Chromium, Brave or Edge executable if needed.

To check an HTTPS preview, run `node drill/release-check.mjs https://your-host.example`
with the actual origin. Use the same checkout, dependency versions and font
selection. A sign-in wall, injected scripts, redirects to another host or
modified files will fail verification. Keep private previews protected.
Where a host requires access control, run the equivalent checks through an
authorized session. Do not paste credentials into this command.

For a live rehearsal batch, `node drill/acceptance.mjs --testnet` requests
12 disposable Friendbot accounts at least one minute apart. Every case
compares a payment and a signer-setting attempt with two predefined answers.
A mismatch or rate limit halts the batch. An inconclusive case sets a failing
exit status. To resume after interruption, append the first unfinished case
number, for example `--testnet 6`. Retain the earlier results separately.
The output includes only public hashes, ledgers and authorization outcomes.

## Acceptance checks

1. Load `/`, `/protect/`, `/demo/`, `/dashboard/`, `/review/`, `/drill/`, `/docs/` and `/support/` directly over HTTPS.
   Check CSP, no-sniff and referrer headers on the deployed host.
2. Open the recorded freeze drill and filter by Rejected. Expect two events. Choose
   Recovery to inspect the recorded public successor digest.
3. In Account check use a public G address on its matching network. Check the
   network request goes to Horizon and contains only the public address.
   Verify a malformed address cannot submit. No wallet prompt should appear.
4. Start a browser drill. Expect five successful transactions, one rejected
   old-key payment and final LFUND balances of 0, 1,000 and 0. Check receipts,
   then export JSON before closing the tab. The export contains public data.
5. Block Horizon in browser developer tools and confirm the UI reports an
   error. Check narrow screens, keyboard focus and reduced motion. Confirm
   that /api/run, /.git/config and /.env do not serve private content.
6. In the 1,000-key challenge, check that no funding or signing happens before consent. Recover before releasing the queued payment. Confirm that both old requests fail with contract error 5 and the new key pays from the original address. Download the receipt and check it in the console. Expect 11 included transactions, or 12 if the payment was released first.

## Wallet and operator sign-off

1. Use a fresh browser profile, a disposable funded testnet account and the
   installed Varial or Freighter extension on the final HTTPS origin. Record
   the commit, URL, browser and extension versions. Never record the seed.
2. In Wallet console choose Testnet. Check the displayed address and origin,
   then decline the message. Expect no verification and no account lookup.
   Repeat with a network mismatch. Restore Testnet and approve only the
   read-only message. Check the account weight against Horizon.
3. Clear the review. Reload and confirm there is no proof badge or saved
   baseline. Revoke the site permission in the extension. Stop the release
   if a transaction request appears during verification.
4. Give five consenting operators the practice link and three minutes each.
   Ask what losing one key does to payments and key replacement, what changes
   when two keys share a laptop, and whether their account changed. Avoid
   hints. Record only elapsed time and answers, with no identifying details.
   The [launch plan](product-plan.md) targets at least four correct explanations
   and zero mistaken beliefs that real funds moved.
5. Record findings from an independent reviewer against the same commit in
   the [review checklist](security-review.md). Track remediation and retest
   before handling real assets or making recovery assurances.

## Operations and limitations

The extension bridge asks only for a public key, network details and a signed
message. It checks possession locally. The signature must match the requested
account, initiating origin, fresh 256-bit nonce, selected network and 90-second
window. The wallet may retain a site permission. Disconnect it in the wallet.
A signature alone cannot authenticate a server request. Never treat a client
badge as access control. Verify the extension flow with a disposable wallet
on the actual HTTPS origin before promoting a build.

Saving a baseline is opt-in. It stores public account information in local
storage. The profile owner can inspect or change it. No login cookie is created. A tab holds browser results until closed or reloaded. The UI
prevents overlapping starts. The older freeze drill also spaces attempts by one minute per page.
This is a usability safeguard. Public service quotas and provider rate
limits still apply. Horizon and Friendbot availability, CORS, resets and
indexing delays can interrupt drills. The host can log static requests.
Inspect host analytics and privacy settings before launch.

Use a preview deployment, record its commit, and promote only after the
checks above pass. Revert to the last known good build if any page requests
secrets, signs on the wrong network, or reports a false success. Independent
security review remains necessary before making custody or recovery claims.
