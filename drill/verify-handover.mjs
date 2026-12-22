import {readFile, stat} from 'node:fs/promises';
import * as sdk from '@stellar/stellar-sdk';
import {verifyHandover} from '../web/verify-handover.mjs';

if (process.argv.length !== 3) {
  console.error('Usage: node drill/verify-handover.mjs receipt.json');
  process.exitCode = 2;
} else {
  try {
    const path = process.argv[2];
    const file = await stat(path);
    if (!file.isFile() || file.size > 32768) throw Error();
    const report = JSON.parse(await readFile(path, 'utf8'));
    const count = await verifyHandover(report, sdk);
    console.log(count + ' handover records and both setup transactions matched Stellar Testnet.');
    console.log('The refused payment has no ledger entry. Its rejection cannot be verified from this file.');
  } catch {
    // Never echo parser errors or user-supplied fields.
    console.error('Could not verify the receipt. Check the file and Stellar Testnet availability.');
    process.exitCode = 1;
  }
}
