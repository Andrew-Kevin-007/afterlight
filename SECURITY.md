# Security

Afterlight is experimental. The recovery contracts run on Stellar Testnet with disposable accounts, and the Mainnet wallet review is read-only. No independent audit has been completed. The [security review](docs/security-review.md) lists what was checked and what is still open.

Do not use these contracts or tools with real funds, and never enter a wallet secret.

## Report a vulnerability

Open the **Security** tab of this repository and choose **Report a vulnerability**. If that button is missing, open an issue that says you have a security report, without the details, and a private channel will be arranged.

Useful reports name the commit or page, the steps, and what an attacker gains. Test only with your own disposable Testnet accounts. Please do not load-test the public site.

The latest commit on `main` and the public site are in scope. Testnet, Horizon, the wallets and other Stellar services belong to their own operators.
