// End-to-end proof on Stellar TESTNET using the exact lib code the UI ships.
// Pool A: 3 of 4 pay, organizer claims before deadline.
// Pool B: 1 pays, deadline passes, organizer claim is rejected, payer refunds.
// Throwaway Friendbot accounts; secrets stay in memory, never printed.
import { Keypair } from '@stellar/stellar-sdk';
import { splitEqual } from '../src/lib/pool.ts';
import {
  claimAll, fetchLockedBalances, fundWithFriendbot, matchParticipants,
  payShare, refundShare,
} from '../src/lib/stellar.ts';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const proof = { network: 'testnet', ranAt: new Date().toISOString() };

async function demoAccount(label) {
  const kp = Keypair.random();
  await fundWithFriendbot(kp.publicKey());
  log(label, kp.publicKey());
  return kp;
}

const organizer = await demoAccount('organizer');
proof.organizer = organizer.publicKey();

// ---- Pool A: claim path ----
const poolA = {
  v: 1, title: 'E2E Makan bareng', organizer: organizer.publicKey(),
  deadline: Math.floor(Date.now() / 1000) + 600,
  participants: splitEqual(40, ['Budi', 'Sari', 'Andi', 'Rina']),
};
proof.poolA = { deadline: poolA.deadline, payments: [] };
const payersA = {};
for (const name of ['Budi', 'Sari', 'Andi']) {
  payersA[name] = await demoAccount(`payer ${name}`);
  const amount = poolA.participants.find((p) => p.name === name).amount;
  const { hash, balanceId } = await payShare(payersA[name], poolA, amount);
  log(`A ${name} paid ${amount} XLM`, hash, balanceId);
  proof.poolA.payments.push({ name, amount, hash, balanceId });
}
let locked = await fetchLockedBalances(poolA);
let matched = matchParticipants(poolA, locked);
log(`A locked=${locked.length} matched=${matched.size}/4`);
if (matched.size !== 3) throw new Error('Pool A: expected 3 matched participants');
// Negative: payer cannot refund before deadline.
try {
  await refundShare(payersA.Budi, matched.get('Budi').id);
  throw new Error('Pool A: early refund unexpectedly succeeded');
} catch (e) {
  if (String(e.message).includes('unexpectedly')) throw e;
  proof.poolA.earlyRefund = 'rejected as expected';
  log('A early refund rejected as expected');
}
proof.poolA.claimTx = await claimAll(organizer, locked.map((b) => b.id));
log('A organizer claimed', proof.poolA.claimTx);
locked = await fetchLockedBalances(poolA);
if (locked.length !== 0) throw new Error('Pool A: balances remain after claim');
log('A escrow empty after claim ✓');

// ---- Pool B: refund path ----
const poolB = {
  v: 1, title: 'E2E Trip batal', organizer: organizer.publicKey(),
  deadline: Math.floor(Date.now() / 1000) + 45,
  participants: splitEqual(20, ['Dedi', 'Eka']),
};
proof.poolB = { deadline: poolB.deadline, payments: [] };
const dedi = await demoAccount('payer Dedi');
{
  const amount = poolB.participants[0].amount;
  const { hash, balanceId } = await payShare(dedi, poolB, amount);
  log(`B Dedi paid ${amount} XLM`, hash, balanceId);
  proof.poolB.payments.push({ name: 'Dedi', amount, hash, balanceId });
}
const waitMs = poolB.deadline * 1000 - Date.now() + 8000;
log(`waiting ${Math.round(waitMs / 1000)}s for pool B deadline…`);
await sleep(waitMs);
locked = await fetchLockedBalances(poolB);
if (locked.length !== 1) throw new Error('Pool B: expected 1 locked balance');
// Negative: organizer cannot claim after deadline.
try {
  await claimAll(organizer, locked.map((b) => b.id));
  throw new Error('Pool B: late organizer claim unexpectedly succeeded');
} catch (e) {
  if (String(e.message).includes('unexpectedly')) throw e;
  proof.poolB.lateOrganizerClaim = 'rejected as expected';
  log('B late organizer claim rejected as expected');
}
proof.poolB.refundTx = await refundShare(dedi, locked[0].id);
log('B Dedi refunded', proof.poolB.refundTx);
locked = await fetchLockedBalances(poolB);
if (locked.length !== 0) throw new Error('Pool B: balances remain after refund');
log('B escrow empty after refund ✓');

console.log('\nPROOF_JSON_START');
console.log(JSON.stringify(proof, null, 2));
console.log('PROOF_JSON_END');
