import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePool, encodePool, poolTotal, splitEqual, validatePool } from '../src/lib/pool.ts';
import { matchParticipants, patunganClaimants, sep7PayUri } from '../src/lib/stellar.ts';
import { Keypair } from '@stellar/stellar-sdk';

const organizer = Keypair.random().publicKey();
const payer = Keypair.random().publicKey();
const deadline = 1893456000;

test('splitEqual sums exactly, remainder distributed', () => {
  const parts = splitEqual(100, ['A', 'B', 'C']);
  assert.equal(parts.reduce((s, p) => s + Number(p.amount), 0).toFixed(7), '100.0000000');
  assert.deepEqual(parts.map((p) => p.amount), ['33.3333334', '33.3333333', '33.3333333']);
});

test('pool encode/decode round-trips through URL hash', () => {
  const pool = {
    v: 1 as const, title: 'Makan bareng 🍜', organizer, deadline,
    participants: splitEqual(40, ['Budi', 'Sari', 'Andi', 'Rina']),
  };
  const back = decodePool(encodePool(pool));
  assert.deepEqual(back, pool);
  assert.equal(poolTotal(pool), 40);
  assert.equal(decodePool('bukan-data-valid'), null);
});

test('validatePool rejects bad organizer and duplicate names', () => {
  const bad = {
    v: 1 as const, title: 'X', organizer: 'bukan-key', deadline,
    participants: [{ name: 'A', amount: '1.0000000' }, { name: 'A', amount: '1.0000000' }],
  };
  assert.ok(validatePool(bad).length >= 2);
});

test('claimants encode organizer-before / payer-not-before deadline', () => {
  const [org, pay] = patunganClaimants(organizer, payer, deadline);
  // stellar-sdk v17 XDR objects are plain JSON-shaped unions.
  const orgXdr = org.toXDRObject() as any;
  const payXdr = pay.toXDRObject() as any;
  assert.ok(orgXdr.v0.destination);
  assert.equal(orgXdr.v0.predicate.type, 'claimPredicateBeforeAbsoluteTime');
  assert.equal(Number(orgXdr.v0.predicate.absBefore), deadline);
  assert.ok(payXdr.v0.destination);
  assert.equal(payXdr.v0.predicate.type, 'claimPredicateNot');
  assert.equal(Number(payXdr.v0.predicate.notPredicate.absBefore), deadline);
});

test('matchParticipants assigns each locked balance once', () => {
  const pool = {
    v: 1 as const, title: 'Kos', organizer, deadline,
    participants: splitEqual(20, ['A', 'B']),
  };
  const locked = [{ id: 'cb1', amount: '10.0000000', sponsor: payer }];
  const matched = matchParticipants(pool, locked);
  assert.equal(matched.size, 1);
  assert.equal(matched.get('A')?.id, 'cb1');
});

test('sep7PayUri builds a web+stellar tx URI with replace fields', () => {
  const pool = {
    v: 1 as const, title: 'Trip', organizer, deadline,
    participants: splitEqual(10, ['A']),
  };
  const uri = sep7PayUri(pool, '10.0000000');
  assert.ok(uri.startsWith('web+stellar:tx?'));
  assert.ok(uri.includes('xdr='));
  assert.ok(decodeURIComponent(uri).includes('sourceAccount'));
});

// ---- expanded coverage (champion iteration: predicate, split, matching, edges) ----
import {
  countdownLabel, formatXlm, isFullyFunded, normalizeAmount, poolId,
} from '../src/lib/pool.ts';
import { describeTxError, explorerTxUrl, isCannotClaim, truncateMemo } from '../src/lib/stellar.ts';

test('splitEqual: single participant gets everything; sums exact across shapes', () => {
  assert.deepEqual(splitEqual(7.5, ['Solo']), [{ name: 'Solo', amount: '7.5000000' }]);
  for (const [total, n] of [[10, 3], [100, 7], [0.3, 4], [999.99, 13], [1, 6]] as const) {
    const names = Array.from({ length: n }, (_, i) => `P${i}`);
    const parts = splitEqual(total, names);
    const sumStroops = parts.reduce((s, p) => s + Math.round(Number(p.amount) * 1e7), 0);
    assert.equal(sumStroops, Math.round(total * 1e7), `${total}/${n}`);
    const stroops = parts.map((p) => Math.round(Number(p.amount) * 1e7));
    assert.ok(Math.max(...stroops) - Math.min(...stroops) <= 1, 'shares differ by at most 1 stroop');
  }
  assert.throws(() => splitEqual(10, ['  ', '']));
});

test('normalizeAmount rejects zero, negative and NaN', () => {
  assert.equal(normalizeAmount(1.5), '1.5000000');
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => normalizeAmount(bad));
  }
});

test('decodePool rejects garbage, wrong version and invalid pools', () => {
  assert.equal(decodePool(''), null);
  assert.equal(decodePool('aGVsbG8'), null); // "hello", not JSON pool
  const pool = { v: 1 as const, title: 'X', organizer, deadline, participants: splitEqual(10, ['A']) };
  assert.equal(decodePool(encodePool({ ...pool, v: 2 as never })), null);
  assert.equal(decodePool(encodePool({ ...pool, participants: [] })), null);
});

test('validatePool catches zero amounts and bad deadlines', () => {
  const base = { v: 1 as const, title: 'X', organizer, deadline, participants: splitEqual(10, ['A']) };
  assert.deepEqual(validatePool(base), []);
  assert.ok(validatePool({ ...base, deadline: -5 }).length >= 1);
  assert.ok(validatePool({ ...base, participants: [{ name: 'A', amount: '0' }] }).length >= 1);
  assert.ok(validatePool({ ...base, title: '  ' }).length >= 1);
});

test('poolId is stable for same config and differs when deadline differs', () => {
  const pool = { v: 1 as const, title: 'X', organizer, deadline, participants: splitEqual(10, ['A']) };
  assert.equal(poolId(pool), poolId({ ...pool }));
  assert.notEqual(poolId(pool), poolId({ ...pool, deadline: deadline + 60 }));
});

test('isFullyFunded gates claim at exact target (stroop precision)', () => {
  const pool = { v: 1 as const, title: 'X', organizer, deadline, participants: splitEqual(30, ['A', 'B', 'C']) };
  assert.equal(isFullyFunded(pool, []), false);
  assert.equal(isFullyFunded(pool, ['10.0000000', '10.0000000']), false);
  assert.equal(isFullyFunded(pool, ['10.0000000', '10.0000000', '9.9999999']), false);
  assert.equal(isFullyFunded(pool, ['10.0000000', '10.0000000', '10.0000000']), true);
});

test('matchParticipants: duplicate amounts each used once, foreign amounts ignored', () => {
  const pool = { v: 1 as const, title: 'X', organizer, deadline, participants: splitEqual(30, ['A', 'B', 'C']) };
  const locked = [
    { id: 'cb1', amount: '10.0000000', sponsor: payer },
    { id: 'cb2', amount: '10.0000000', sponsor: payer },
    { id: 'cbX', amount: '99.0000000', sponsor: payer },
  ];
  const matched = matchParticipants(pool, locked);
  assert.equal(matched.size, 2);
  assert.notEqual(matched.get('A')?.id, matched.get('B')?.id);
});

test('countdown and amount formatting localize EN/ID', () => {
  const now = deadline * 1000;
  assert.equal(countdownLabel(deadline - 60, now, 'en'), 'deadline passed');
  assert.equal(countdownLabel(deadline - 60, now, 'id'), 'deadline lewat');
  assert.ok(countdownLabel(deadline + 30 * 60, now, 'en').includes('min'));
  assert.ok(countdownLabel(deadline + 30 * 60, now, 'id').includes('menit'));
  assert.equal(formatXlm('10.5', 'en'), '10.5 XLM');
  assert.equal(formatXlm('10.5', 'id'), '10,5 XLM');
});

test('protocol rejection is detected and described in both languages', () => {
  const err = { response: { data: { extras: { result_codes: { operations: ['op_cannot_claim'] } } } } };
  assert.equal(isCannotClaim(err), true);
  assert.equal(isCannotClaim(new Error('network down')), false);
  assert.ok(describeTxError(err, 'en').includes('op_cannot_claim'));
  assert.ok(describeTxError(err, 'id').includes('Ditolak protokol'));
  assert.equal(describeTxError(new Error('boom'), 'en'), 'boom');
});

test('explorer URLs point at testnet', () => {
  assert.equal(
    explorerTxUrl('abc123'),
    'https://stellar.expert/explorer/testnet/tx/abc123',
  );
});

test('sep7PayUri carries network passphrase and message', () => {
  const pool = { v: 1 as const, title: 'Trip', organizer, deadline, participants: splitEqual(10, ['A']) };
  const uri = sep7PayUri(pool, '10.0000000');
  const params = new URLSearchParams(uri.split('?')[1]);
  assert.ok(params.get('network_passphrase')?.startsWith('Test SDF Network'));
  assert.equal(params.get('msg'), 'Patungan: Trip');
});

test('truncateMemo caps at 28 bytes UTF-8 safely (long/emoji titles)', () => {
  const enc = new TextEncoder();
  for (const input of ['patungan:Judge demo — group dinner', 'patungan:' + '🍜'.repeat(20), 'short']) {
    const out = truncateMemo(input);
    assert.ok(enc.encode(out).length <= 28, input);
    assert.ok(input.startsWith(out));
  }
  assert.equal(truncateMemo('short'), 'short');
});

// ---- champion iteration 10-12: pool-id matching, USDC asset, Freighter helpers ----
import {
  applyPoolFingerprint, formatAmount, newPoolPid, poolAssetCode, poolMemo,
} from '../src/lib/pool.ts';
import {
  horizonAssetId, poolAsset, USDC_TESTNET_ISSUER,
} from '../src/lib/stellar.ts';

test('pool pid fingerprint: deadline second encodes pid, minute preserved', () => {
  const base = { v: 1 as const, title: 'X', organizer, deadline: 1893456000, participants: splitEqual(10, ['A']) };
  const a = applyPoolFingerprint({ ...base, pid: '00000001' });
  const b = applyPoolFingerprint({ ...base, pid: '3c000001' }); // 0x3c=60 -> second 0
  const c = applyPoolFingerprint({ ...base, pid: '1e000001' }); // 0x1e=30 -> second 30
  assert.equal(a.deadline % 60, 0);
  assert.equal(c.deadline % 60, 30);
  assert.notEqual(a.deadline, c.deadline); // same minute, different predicate deadline
  assert.equal(Math.floor(a.deadline / 60), Math.floor(base.deadline / 60));
  assert.equal(applyPoolFingerprint(base).deadline, base.deadline); // old links untouched
  assert.match(newPoolPid(), /^[0-9a-f]{8}$/);
  assert.notEqual(newPoolPid(), newPoolPid());
});

test('pool memo carries pid and fits the 28-byte cap; pid validated', () => {
  const pool = { v: 1 as const, title: 'Judul sangat panjang sekali 🍜🍜🍜', organizer, deadline, pid: 'abcd1234', participants: splitEqual(10, ['A']) };
  assert.equal(poolMemo(pool), 'ptg:abcd1234:pay');
  assert.ok(new TextEncoder().encode(poolMemo(pool, 'claim')).length <= 28);
  assert.deepEqual(validatePool(pool), []);
  assert.ok(validatePool({ ...pool, pid: 'XYZ' }).length >= 1);
  assert.deepEqual(decodePool(encodePool(pool)), pool);
});

test('USDC pool asset: Circle testnet issuer, horizon id, formatting, old links stay XLM', () => {
  const usdc = { v: 1 as const, title: 'Kos', organizer, deadline, asset: 'USDC' as const, participants: splitEqual(20, ['A', 'B']) };
  const xlm = { v: 1 as const, title: 'Kos', organizer, deadline, participants: splitEqual(20, ['A', 'B']) };
  assert.equal(poolAssetCode(usdc), 'USDC');
  assert.equal(poolAssetCode(xlm), 'XLM');
  assert.equal(poolAsset(usdc).getCode(), 'USDC');
  assert.equal(poolAsset(usdc).getIssuer(), USDC_TESTNET_ISSUER);
  assert.ok(poolAsset(xlm).isNative());
  assert.equal(horizonAssetId(usdc), `USDC:${USDC_TESTNET_ISSUER}`);
  assert.equal(horizonAssetId(xlm), 'native');
  assert.equal(formatAmount('10.5', 'USDC', 'en'), '10.5 USDC');
  assert.equal(formatAmount('10.5', 'USDC', 'id'), '10,5 USDC');
  assert.deepEqual(decodePool(encodePool(usdc)), usdc);
  assert.ok(validatePool({ ...usdc, asset: 'BTC' as never }).length >= 1);
});

test('sep7PayUri for a USDC pool locks USDC, not XLM', () => {
  const pool = { v: 1 as const, title: 'Trip', organizer, deadline, asset: 'USDC' as const, pid: 'abcd1234', participants: splitEqual(10, ['A']) };
  const uri = sep7PayUri(pool, '10.0000000');
  const xdr = new URLSearchParams(uri.split('?')[1]).get('xdr')!;
  // Decode the tx and inspect the createClaimableBalance asset.
  return import('@stellar/stellar-sdk').then(({ TransactionBuilder, Networks }) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET) as any;
    const op = tx.operations[0];
    assert.equal(op.type, 'createClaimableBalance');
    assert.equal(op.asset.getCode(), 'USDC');
    assert.equal(op.asset.getIssuer(), USDC_TESTNET_ISSUER);
    assert.equal(new TextDecoder().decode(tx.memo.value), 'ptg:abcd1234:pay');
  });
});

import { connectFreighter, isTestnetPassphrase, signWithFreighter, type FreighterApi } from '../src/lib/freighter.ts';
import { Networks } from '@stellar/stellar-sdk';

const fakeFreighter = (over: Partial<FreighterApi> = {}): FreighterApi => ({
  isConnected: async () => ({ isConnected: true }),
  requestAccess: async () => ({ address: payer }),
  getNetworkDetails: async () => ({
    network: 'TESTNET', networkUrl: 'https://horizon-testnet.stellar.org',
    networkPassphrase: Networks.TESTNET,
  }),
  signTransaction: async () => ({ signedTxXdr: 'SIGNED', signerAddress: payer }),
  ...over,
}) as FreighterApi;

test('freighter connect: happy path returns address; testnet passphrase guard', async () => {
  assert.equal(await connectFreighter(fakeFreighter()), payer);
  assert.equal(isTestnetPassphrase(Networks.TESTNET), true);
  assert.equal(isTestnetPassphrase(Networks.PUBLIC), false);
  assert.equal(isTestnetPassphrase(undefined), false);
});

test('freighter connect: not installed / wrong network / rejected are coded errors', async () => {
  await assert.rejects(
    connectFreighter(fakeFreighter({ isConnected: async () => ({ isConnected: false }) })),
    (e: any) => e.code === 'FREIGHTER_NOT_INSTALLED',
  );
  await assert.rejects(
    connectFreighter(fakeFreighter({
      getNetworkDetails: async () => ({
        network: 'PUBLIC', networkUrl: 'https://horizon.stellar.org',
        networkPassphrase: Networks.PUBLIC,
      }),
    })),
    (e: any) => e.code === 'FREIGHTER_WRONG_NETWORK',
  );
  await assert.rejects(
    connectFreighter(fakeFreighter({
      requestAccess: async () => ({ address: '', error: { message: 'user declined' } as any }),
    })),
    (e: any) => e.code === 'FREIGHTER_REJECTED',
  );
});

test('freighter sign: returns signed XDR, rejects signer mismatch and user decline', async () => {
  assert.equal(await signWithFreighter('UNSIGNED', payer, fakeFreighter()), 'SIGNED');
  await assert.rejects(
    signWithFreighter('UNSIGNED', payer, fakeFreighter({
      signTransaction: async () => ({ signedTxXdr: 'S', signerAddress: organizer }),
    })),
    (e: any) => e.code === 'FREIGHTER_REJECTED',
  );
  await assert.rejects(
    signWithFreighter('UNSIGNED', payer, fakeFreighter({
      signTransaction: async () => ({ signedTxXdr: '', signerAddress: '', error: { message: 'declined' } as any }),
    })),
    (e: any) => e.code === 'FREIGHTER_REJECTED',
  );
});

import { filterLockedRecords } from '../src/lib/stellar.ts';

test('filterLockedRecords: asset + exact deadline predicates + 2 claimants only', () => {
  const pool = { v: 1 as const, title: 'X', organizer, deadline, asset: 'USDC' as const, participants: splitEqual(10, ['A']) };
  const rec = (over: Record<string, unknown>) => ({
    id: 'cb', amount: '10.0000000', sponsor: payer, asset: horizonAssetId(pool),
    claimants: [
      { destination: organizer, predicate: { abs_before_epoch: deadline } },
      { destination: payer, predicate: { not: { abs_before_epoch: deadline } } },
    ],
    ...over,
  });
  const records = [
    rec({ id: 'good' }),
    rec({ id: 'wrong-asset', asset: 'native' }),
    rec({ id: 'wrong-deadline', claimants: [
      { destination: organizer, predicate: { abs_before_epoch: deadline + 60 } },
      { destination: payer, predicate: { not: { abs_before_epoch: deadline + 60 } } },
    ] }),
    rec({ id: 'one-claimant', claimants: [
      { destination: organizer, predicate: { abs_before_epoch: deadline } },
    ] }),
    rec({ id: 'swapped-predicates', claimants: [
      { destination: organizer, predicate: { not: { abs_before_epoch: deadline } } },
      { destination: payer, predicate: { abs_before_epoch: deadline } },
    ] }),
  ];
  assert.deepEqual(filterLockedRecords(records, pool).map((b) => b.id), ['good']);
});
