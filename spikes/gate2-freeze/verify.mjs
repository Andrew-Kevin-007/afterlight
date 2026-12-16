// Read-only: re-check every hash in the evidence files against testnet Horizon.
import { readFileSync } from 'node:fs';

const HORIZON = 'https://horizon-testnet.stellar.org';
let mismatches = 0;

for (const file of ['evidence-main.json', 'evidence-trigger.json']) {
  const { evidence } = JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
  // A rejected F shares its hash with the same F later submitted with a valid signature.
  const landed = new Set(evidence.filter((e) => e.hash && e.ledger).map((e) => e.hash));
  const hashed = evidence.filter((e) => e.hash);
  for (const e of hashed) {
    const res = await fetch(`${HORIZON}/transactions/${e.hash}`);
    if (!res.ok && res.status !== 404) throw new Error(`${e.step}: HTTP ${res.status}`);
    const tx = res.ok ? await res.json() : null;
    const matches = e.result === 'rejected at submission'
      ? tx === null || landed.has(e.hash)
      : tx?.ledger === e.ledger && tx.successful === !e.result.startsWith('failed');
    if (!matches) {
      mismatches += 1;
      console.log(`MISMATCH ${file} ${e.step} ${e.hash}`);
    }
  }
  console.log(`${file}: checked ${hashed.length} records`);
}

console.log(mismatches ? `${mismatches} mismatch(es)` : 'all records match');
process.exitCode = mismatches ? 1 : 0;
