// Gate 2 (docs/gates/day1-gates.md): main path steps 1-7 and variants 8-9. Testnet only.
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import {
  PASSPHRASE, account, arm, armedState, build, expect, expectFrozen, fund, hex, lookupTx,
  mustBeRejected, mustFailInLedger, mustSucceed, preAuthSigners, record, saveEvidence, sign,
  snapshot, submitXdr, weightedSigners,
} from './lib.mjs';

async function send(step, source, operations, ...signers) {
  const tx = build(source.publicKey(), (await account(source.publicKey())).sequence, operations);
  return mustSucceed(step, sign(tx, ...(signers.length ? signers : [source])));
}

const tryPayment = async (source, signer, destination) => sign(build(
  source.publicKey(), (await account(source.publicKey())).sequence,
  [Operation.payment({ destination, asset: Asset.native(), amount: '1' })],
), signer);

async function mainPath() {
  const [g, issuer, extra] = [Keypair.random(), Keypair.random(), Keypair.random()];
  await fund(g, issuer);
  record('step1 accounts', { G: g.publicKey(), issuer: issuer.publicKey(), extraSigner: extra.publicKey() });

  const asset = new Asset('TEST', issuer.publicKey());
  await send('step1 trustline', g, [Operation.changeTrust({ asset })]);
  await send('step1 asset payment to G', issuer, [
    Operation.payment({ destination: g.publicKey(), asset, amount: '1000' }),
  ]);
  // A second signer and non-zero thresholds, so F has a signer to remove and weights matter.
  await send('step1 G signer setup', g, [Operation.setOptions({
    masterWeight: 2, lowThreshold: 1, medThreshold: 2, highThreshold: 2,
    signer: { ed25519PublicKey: extra.publicKey(), weight: 1 },
  })]);

  const lifeboat = await arm('steps2-4', g, { otherSigners: [extra.publicKey()] });
  record('steps2-4 armed state', await armedState('steps2-4', g, lifeboat));

  await send('step5 everyday payment from G', g, [
    Operation.payment({ destination: issuer.publicKey(), asset: Asset.native(), amount: '5' }),
  ]);
  const before = await snapshot(g.publicKey());
  record('step5 state before F', { G: before });

  await mustSucceed('step6 F with no signatures', lifeboat.freeze);
  await expectFrozen('step6', g, lifeboat, before);

  for (const [name, signer] of [['old master key', g], ['removed signer', extra]]) {
    const codes = await mustBeRejected(
      `step7 payment signed by ${name}`, await tryPayment(g, signer, issuer.publicKey()),
    );
    expect(`step7 ${name}`, codes.transaction, 'tx_bad_auth');
  }
}

async function feeBumpVariant() {
  const [g, k] = [Keypair.random(), Keypair.random()];
  await fund(g, k);
  record('step8 accounts', { G2: g.publicKey(), K: k.publicKey() });
  const lifeboat = await arm('step8', g);
  record('step8 armed state', await armedState('step8', g, lifeboat));
  const before = await snapshot(g.publicKey());
  const tBalance = (await snapshot(lifeboat.t.publicKey())).balances.XLM;

  const bump = TransactionBuilder.buildFeeBumpTransaction(k, '2000', lifeboat.freeze, PASSPHRASE);
  bump.sign(k);
  const hash = await mustSucceed('step8 F2 in a fee-bump paid by K', bump, {
    innerHash: hex(lifeboat.freeze.hash()), innerSignatures: lifeboat.freeze.signatures.length,
  });
  const included = await lookupTx(hash);
  expect('step8 fee paid by K', included.fee_account, k.publicKey());
  record('step8 fee', { feeAccount: included.fee_account, feeChargedStroops: included.fee_charged });
  await expectFrozen('step8', g, lifeboat, before);
  expect('step8 T2 paid no fee', (await snapshot(lifeboat.t.publicKey())).balances.XLM, tBalance);
}

async function failingVariant() {
  const [g, scratch] = [Keypair.random(), Keypair.random()];
  await fund(g, scratch);
  record('step9 accounts', { G3: g.publicKey(), scratch: scratch.publicKey() });

  // "Removing a signer that does not exist, if that fails (check)".
  const probe = sign(build(scratch.publicKey(), (await account(scratch.publicKey())).sequence, [
    Operation.setOptions({ signer: { ed25519PublicKey: Keypair.random().publicKey(), weight: 0 } }),
  ]), scratch);
  const outcome = await submitXdr(probe.toXDR());
  record('step9 probe: remove a signer that does not exist', {
    hash: hex(probe.hash()), ledger: outcome.ledger,
    result: outcome.successful ? 'success (no-op), so it cannot be used to force a failure' : 'failed',
    codes: outcome.codes,
  });
  const source = g.publicKey();
  const failingOp = outcome.successful
    ? Operation.manageData({ source, name: 'no-such-entry', value: null })
    : Operation.setOptions({
      source, signer: { ed25519PublicKey: Keypair.random().publicKey(), weight: 0 },
    });

  const lifeboat = await arm('step9', g, { extraOps: [failingOp] });
  record('step9 armed state', await armedState('step9', g, lifeboat));
  const before = await snapshot(g.publicKey());

  const codes = await mustFailInLedger('step9 F3 fails on purpose', lifeboat.freeze);
  expect('step9 transaction code', codes.transaction, 'tx_failed');

  const after = await snapshot(g.publicKey());
  const trigger = await snapshot(lifeboat.t.publicKey());
  expect('step9 G3 pre-auth burned', preAuthSigners(after), []);
  expect('step9 T3 pre-auth burned', preAuthSigners(trigger), []);
  expect('step9 G3 keeps its own signers', weightedSigners(after),
    weightedSigners(before).filter((s) => s.type !== 'preauth_tx'));
  expect('step9 G3 balances', after.balances, before.balances);
  expect('step9 T3 sequence consumed', trigger.sequence, String(BigInt(lifeboat.tSequence) + 1n));
  record('step9 state after F3', { G: after, T: trigger });
}

try {
  await mainPath();
  await feeBumpVariant();
  await failingVariant();
  record('gate2', { verdict: 'all expectations held' });
} finally {
  saveEvidence('./evidence-main.json');
}
