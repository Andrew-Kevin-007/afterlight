import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { xdr } from '@stellar/stellar-sdk';
import { verifyReport } from './verify.mjs';

// Counterfactual protocol transition for the pre-enrollment path. Assumes the
// exercise checkpoint is trusted and its master alone had sufficient weight.
export function modelDelegation(report) {
  verifyReport(report);
  const entry = xdr.AccountEntry.fromXdr(report.checkpoint.entry, 'hex');
  const [weight,,,high] = entry.thresholds.value;
  assert.ok(weight >= Math.max(1,high), 'master could not enroll alone');
  const enrolled = report.transactions.find(t=>t.step === 'Enroll post-quantum successor');
  assert.ok(enrolled.ledger <= report.checkpoint.ledger,'late enrollment');
  return report.after.map((a,index) => ({
    address: a.address,
    holdings: { LFUND: a.LFUND, XLM: a.XLM, issuer: report.issuer, authorized: a.authorized },
    ed25519Retired: true,
    successor: index === 1 ? report.enrolledControl : null,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = JSON.parse(readFileSync(process.argv[2] ?? 'out/example/report.json'));
  console.log('[REFERENCE IMPLEMENTATION] Assumes retirement of Ed25519 and a trusted pre-break enrollment. No ledger writes.');
  console.log(JSON.stringify(modelDelegation(report),null,2));
}
