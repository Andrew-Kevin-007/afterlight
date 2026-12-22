// Disposable testnet experiment for spikes/gate4-lifeboat/contract only.
// No network I/O on import. Upload requires an explicit flag and a matching digest.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as sdk from '@stellar/stellar-sdk';
import * as chain from './chain.mjs';
import { hex, sha } from './native.mjs';
import { runLifeboat, WASM_HASH } from '../web/lifeboat.mjs';

const usage = 'Usage: node drill/lifeboat-gate.mjs --testnet <gate4 WASM SHA-256> [--upload-built]';
const modulePath = new URL('../spikes/gate4-lifeboat/contract/target/wasm32v1-none/release/lifeboat_gate.wasm', import.meta.url);

export function argumentsForGate(args) {
  const upload = args.length === 3 && args[2] === '--upload-built';
  if ((!upload && args.length !== 2) || args[0] !== '--testnet' || args[1] !== WASM_HASH) {
    throw Error(usage);
  }
  return { hash: args[1], upload };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let stage = usage;
  const transactions = [];
  try {
    const { hash, upload } = argumentsForGate(process.argv.slice(2));
    const testnet = { ...chain, checkReplay: (invoke, claim) => invoke('Replay claim', claim, 4) };
    if (upload) {
      stage = 'verify gate4 WASM';
      const wasm = readFileSync(modulePath);
      if (hex(sha(wasm)) !== hash) throw Error('Local Gate 4 module mismatch');
      testnet.uploadBuilt = invoke => invoke('Upload gate4', sdk.Operation.uploadContractWasm({ wasm }));
    }
    const receipt = await runLifeboat({
      sdk, chain: testnet,
      onStage(name) { stage = name; },
      onEvent(event) { transactions.push(event); },
    });
    process.stdout.write(JSON.stringify(receipt, null, 2) + '\n');
  } catch {
    // Never print a transport exception, request body or an argument supplied by the caller.
    process.stderr.write(JSON.stringify({ stopped: stage, transactions }) + '\n');
    process.exitCode = 1;
  }
}
