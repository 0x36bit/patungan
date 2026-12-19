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
