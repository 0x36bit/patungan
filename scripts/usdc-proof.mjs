// Live USDC proof: one atomic tx adds the trustline, buys exact testnet
// USDC with XLM on the DEX, and locks it in escrow; organizer (no trustline
// yet) claims it. Throwaway Friendbot accounts, Stellar testnet only.
//   npm run usdc-proof
import { applyPoolFingerprint, newPoolPid, splitEqual } from '../src/lib/pool.ts';
import {
  assetBalance, claimAll, fetchLockedBalances, fundWithFriendbot,
  newDemoKeypair, payShare, quoteUsdcSwapXlm,
} from '../src/lib/stellar.ts';

const organizer = newDemoKeypair();
const payer = newDemoKeypair();
await Promise.all([organizer, payer].map((kp) => fundWithFriendbot(kp.publicKey())));
console.log('organizer', organizer.publicKey());
console.log('payer    ', payer.publicKey());
console.log('DEX quote 2 USDC =', await quoteUsdcSwapXlm('2.0000000'), 'XLM');

const pool = applyPoolFingerprint({
  v: 1, title: 'USDC proof — kos', organizer: organizer.publicKey(),
  deadline: Math.floor(Date.now() / 1000) + 600, asset: 'USDC', pid: newPoolPid(),
  participants: splitEqual(2, ['Budi']),
});
console.log('pool pid', pool.pid, 'deadline', pool.deadline);

const { hash: payHash, balanceId } = await payShare(payer, pool, '2.0000000', { autoSwap: true });
console.log('pay (trustline+swap+escrow, 1 tx)', payHash, 'balance', balanceId);

const locked = await fetchLockedBalances(pool);
console.log('locked on Horizon:', JSON.stringify(locked));
if (locked.length !== 1 || Number(locked[0].amount) !== 2) throw new Error('USDC escrow not found on Horizon');

const claimHash = await claimAll(organizer, locked.map((b) => b.id), pool);
console.log('organizer claim (trustline auto-added)', claimHash);
console.log('organizer USDC balance now', (await assetBalance(organizer.publicKey(), pool)).balance);
console.log('escrow after claim:', (await fetchLockedBalances(pool)).length);
console.log('Verify: https://stellar.expert/explorer/testnet/tx/' + payHash);
console.log('Verify: https://stellar.expert/explorer/testnet/tx/' + claimHash);
