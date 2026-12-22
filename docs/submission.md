# Afterlight • Change the key. Keep the account.

Someone copied the key your team uses to send payments. You still have it. So do they. How do you make their copy useless and still send the next payment?

Afterlight lets Stellar payment operators run two real Testnet experiments on disposable accounts. Both require advance preparation. No wallet installation or mainnet funds are needed.

## What to try

1. Open the live demo. Send a payment, retire the original signer and try that key again while there is still enough money. The browser verifies the signature locally. Stellar refuses the payment because the key has zero weight. Pay with the backup and compare the three attempts.
2. Open **Your challenge**. Choose an amount and repeat with fresh keys. Check the signed envelopes and committed transaction using the receipt verifier.
3. Open **Post-quantum recovery** in a browser with WebCrypto ML-DSA-65. Freeze the account and use the contract to recover the approved 10 XLM to a new address. It started with 5 XLM. Send 8 XLM to prove the recovered money can move.

## What to inspect

The first route uses a separate trigger account and a signed payload to preauthorize one precise change. The second combines a HashX-gated freeze, a limited native Stellar Asset Contract allowance and ML-DSA checks on Soroban. The original address in this second path stays frozen. The payment from the destination uses ordinary Stellar authorization.

The console separates included transactions from a refusal at submission. Only included transactions have explorer links. The [README](../README.md) covers reproduction and [Gate 4 evidence](../drill/lifeboat-gate.receipt.json) includes the contract address and all recorded ledger numbers.

An attacker who acts before the switch may still win. This is experimental Testnet software. Independent custody, recovery after closing the tab and mainnet operation are outside this release.
