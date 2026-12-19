// Patungan spike: claimable-balance all-or-refund on Stellar TESTNET only.
// Friendbot-funded throwaway accounts. Keys live in .keys.json (gitignored).
import { Keypair, Horizon, TransactionBuilder, Networks, Operation, Asset, Claimant } from '@stellar/stellar-sdk';
import { writeFileSync, existsSync, readFileSync, chmodSync } from 'node:fs';

const server = new Horizon.Server('https://horizon-testnet.stellar.org');
const NET = Networks.TESTNET;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function friendbot(pub) {
  const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(pub)}`);
  if (!res.ok) throw new Error(`friendbot ${res.status}`);
  return res.json();
}

async function submit(kp, buildOps, memo) {
  let account;
  for (let attempt = 1; ; attempt++) {
    try { account = await server.loadAccount(kp.publicKey()); break; }
    catch (e) { if (attempt >= 5) throw e; await sleep(3000); }
  }
  const builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase: NET });
  for (const op of buildOps) builder.addOperation(op);
  const tx = builder.setTimeout(180).build();
  tx.sign(kp);
  let res;
  for (let attempt = 1; ; attempt++) {
    try { res = await server.submitTransaction(tx); break; }
    catch (e) {
      if (e.response?.data?.extras) throw e; // real tx rejection, don't retry
      if (attempt >= 4) throw e;
      console.log(`${memo}: network error, retry ${attempt}`);
      await sleep(3000);
    }
  }
  console.log(`${memo}: ${res.hash}`);
  return res.hash;
}

function claimableOps(payer, organizer, amount, deadlineUnix) {
  return [Operation.createClaimableBalance({
    asset: Asset.native(),
    amount,
    claimants: [
      new Claimant(organizer, Claimant.predicateBeforeAbsoluteTime(String(deadlineUnix))),
      new Claimant(payer, Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(deadlineUnix)))),
    ],
  })];
}

async function findBalanceId(sponsor, amount) {
  for (let attempt = 1; ; attempt++) {
    try {
      const page = await server.claimableBalances().sponsor(sponsor).limit(10).order('desc').call();
      const rec = page.records.find((r) => r.amount === amount);
      return rec?.id ?? null;
    } catch (e) {
      if (attempt >= 5) throw e;
      await sleep(3000);
    }
  }
}

const roles = ['organizer', 'payer1', 'payer2'];
let keys;
if (existsSync('.keys.json')) {
  keys = JSON.parse(readFileSync('.keys.json', 'utf8'));
} else {
  keys = Object.fromEntries(roles.map((r) => [r, Keypair.random().secret()]));
  writeFileSync('.keys.json', JSON.stringify(keys), { mode: 0o600 });
  chmodSync('.keys.json', 0o600);
}
const kp = Object.fromEntries(roles.map((r) => [r, Keypair.fromSecret(keys[r])]));
for (const r of roles) console.log(r, kp[r].publicKey());

for (const r of roles) {
  try { await server.loadAccount(kp[r].publicKey()); }
  catch { await friendbot(kp[r].publicKey()); console.log(r, 'funded by friendbot'); }
}

const results = { network: 'testnet', accounts: Object.fromEntries(roles.map((r) => [r, kp[r].publicKey()])) };

// Path A: organizer claims before deadline
const deadlineA = Math.floor(Date.now() / 1000) + 300;
results.poolA = { deadline: deadlineA, balanceId: await findBalanceId(kp.payer1.publicKey(), '10.0000000') };
if (!results.poolA.balanceId) {
  results.poolA.createTx = await submit(kp.payer1, claimableOps(kp.payer1.publicKey(), kp.organizer.publicKey(), '10.0000000', deadlineA), 'A create CB 10 XLM');
  results.poolA.balanceId = await findBalanceId(kp.payer1.publicKey(), '10.0000000');
} else {
  results.poolA.createTx = '92d25f7d42a293f721f16cca7d95d90ffdfcc693554acdce384f31465ff64a05'; // earlier run
  results.poolA.note = 'balance reused from earlier run; deadline predicate from that tx';
}
// negative: payer cannot refund before deadline
try {
  await submit(kp.payer1, [Operation.claimClaimableBalance({ balanceId: results.poolA.balanceId })], 'A payer early refund (must fail)');
  results.poolA.earlyRefund = 'UNEXPECTED SUCCESS';
} catch (e) {
  results.poolA.earlyRefund = `rejected as expected (${e.response?.data?.extras?.result_codes?.operations?.join(',') || e.message})`;
  console.log('A early refund rejected as expected');
}
results.poolA.claimTx = await submit(kp.organizer, [Operation.claimClaimableBalance({ balanceId: results.poolA.balanceId })], 'A organizer claim');

// Path B: payer refunds after deadline
const deadlineB = Math.floor(Date.now() / 1000) + 30;
results.poolB = {
  deadline: deadlineB,
  createTx: await submit(kp.payer2, claimableOps(kp.payer2.publicKey(), kp.organizer.publicKey(), '5.0000000', deadlineB), 'B create CB 5 XLM'),
};
results.poolB.balanceId = await findBalanceId(kp.payer2.publicKey(), '5.0000000');
// negative: organizer claim works before deadline, so test payer early refund instead, then wait
try {
  await submit(kp.payer2, [Operation.claimClaimableBalance({ balanceId: results.poolB.balanceId })], 'B payer early refund (must fail)');
  results.poolB.earlyRefund = 'UNEXPECTED SUCCESS';
} catch {
  results.poolB.earlyRefund = 'rejected as expected';
  console.log('B early refund rejected as expected');
}
const waitMs = deadlineB * 1000 - Date.now() + 8000;
console.log(`waiting ${Math.round(waitMs / 1000)}s for deadline B...`);
await sleep(waitMs);
// negative: organizer cannot claim after deadline
try {
  await submit(kp.organizer, [Operation.claimClaimableBalance({ balanceId: results.poolB.balanceId })], 'B organizer late claim (must fail)');
  results.poolB.lateOrganizerClaim = 'UNEXPECTED SUCCESS';
} catch {
  results.poolB.lateOrganizerClaim = 'rejected as expected';
  console.log('B late organizer claim rejected as expected');
}
results.poolB.refundTx = await submit(kp.payer2, [Operation.claimClaimableBalance({ balanceId: results.poolB.balanceId })], 'B payer refund');

writeFileSync('spike-results.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
