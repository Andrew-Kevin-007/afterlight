# Gate 2: pre-authorized freeze on testnet (throwaway)

```bash
npm ci
node gate2.mjs     # steps 1-9, writes evidence-main.json
node trigger.mjs   # trigger-condition checks, writes evidence-trigger.json (build contract/ first)
node verify.mjs    # re-checks every recorded hash against Horizon
```

Keys live only in process memory. Results: `docs/gates/results.md`.
