# Publishing Afterlight

## Public architecture

The public app consists of six static pages. JavaScript in the visitor’s browser
reads public account data from Horizon, creates fresh testnet accounts for
drills, and checks receipts. No operator wallet, database, API secret,
shared worker or server-side session is required. A public account lookup
never feeds an address to the transaction builder. The builder generates its
own issuer, source, recipients and gate for each run. Only the testnet
passphrase is used for signing.

| Capability | Where it runs | What leaves the browser |
| --- | --- | --- |
| Verify address key | Browser and Varial extension | Origin-bound SEP-53 challenge to the wallet, then a public account lookup on success |
| Rehearse signer rules | Browser | Fresh testnet keys, numeric policy and signed testnet operations |
| Check signer weights | Browser | Selected public address to the selected Horizon network |
| New drill | Browser | Temporary public keys, Friendbot request, signed testnet envelopes |
| Check receipts | Browser | Successful transaction hashes to testnet Horizon |
| Browse example | Browser | Static asset and report requests |
| Full ML-DSA and seed proof exercise | Local CLI and loopback server | Public testnet transactions via the native workflow |

The browser rehearsal uses a separate temporary trigger key. It demonstrates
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
above as one build command joined with `&&`. The output includes the SDK,
fonts and art, six HTML routes, public example JSON, licenses and a Pages
headers file. Vercel settings are in `vercel.json`. No framework preset,
SPA fallback, secrets or environment variables are needed. Keep deployment
artifacts clean by building in a fresh working tree. Never publish the
repository root, `out/`, `target/`, source checkout or the local Node service.

## Acceptance checks

1. Load `/`, `/dashboard/`, `/review/`, `/drill/`, `/docs/` and `/support/` directly over HTTPS.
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
prevents overlapping starts and spaces attempts by one minute per page.
This is a usability safeguard. Public service quotas and provider rate
limits still apply. Horizon and Friendbot availability, CORS, resets and
indexing delays can interrupt drills. The host can log static requests.
Inspect host analytics and privacy settings before launch.

Use a preview deployment, record its commit, and promote only after the
checks above pass. Revert to the last known good build if any page requests
secrets, signs on the wrong network, or reports a false success. Independent
security review remains necessary before making custody or recovery claims.
