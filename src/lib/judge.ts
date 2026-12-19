// Judge mode: one click proves BOTH paths live on Stellar testnet in ~60s.
// Pool A (claim path) and Pool B (refund path) run concurrently against
// throwaway Friendbot accounts. Secrets exist only in memory for this run.
import { splitEqual, type PoolConfig } from './pool.ts';
import {
  claimAll, fetchLockedBalances, fundWithFriendbot, isCannotClaim,
  newDemoKeypair, payShare, refundShare, type LockedBalance,
} from './stellar.ts';

export const JUDGE_STEPS = [
  'jFund', 'jPoolA', 'jPayA', 'jEarlyRefund', 'jClaim',
  'jPoolB', 'jWait', 'jLateClaim', 'jRefund',
] as const;
export type JudgeStep = (typeof JUDGE_STEPS)[number];

export interface JudgeEvent {
  step: JudgeStep;
  state: 'run' | 'ok' | 'fail';
  hashes?: string[];
  note?: 'rejected';
}

export interface JudgeResult {
  elapsedMs: number;
  organizer: string;
  poolA: PoolConfig;
  poolB: PoolConfig;
  hashes: { paymentsA: string[]; claimA: string; paymentB: string; refundB: string };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitLocked(pool: PoolConfig, count: number, timeoutMs = 45_000): Promise<LockedBalance[]> {
  const start = Date.now();
  for (;;) {
    const locked = await fetchLockedBalances(pool).catch(() => [] as LockedBalance[]);
    if (locked.length === count) return locked;
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Horizon shows ${locked.length}/${count} locked balances after ${timeoutMs / 1000}s`);
    }
    await sleep(2000);
  }
}

/** Run fn expecting the protocol to reject it with op_cannot_claim specifically. */
async function expectProtocolRejection(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    if (isCannotClaim(e)) return;
    throw e;
  }
  throw new Error(`${label} unexpectedly succeeded — predicate direction is wrong`);
}

export async function runJudgeDemo(onEvent: (e: JudgeEvent) => void): Promise<JudgeResult> {
  const t0 = Date.now();
  const emit = (step: JudgeStep, state: JudgeEvent['state'], extra: Partial<JudgeEvent> = {}) =>
    onEvent({ step, state, ...extra });

  // 1) Five throwaway accounts, funded in parallel.
  emit('jFund', 'run');
  const organizer = newDemoKeypair();
  const payersA = [newDemoKeypair(), newDemoKeypair(), newDemoKeypair()]; // Budi, Sari, Andi
  const dedi = newDemoKeypair();
  await Promise.all(
    [organizer, ...payersA, dedi].map((kp) => fundWithFriendbot(kp.publicKey())),
  );
  emit('jFund', 'ok');

  const now = Math.floor(Date.now() / 1000);
  const poolA: PoolConfig = {
    v: 1, title: 'Judge demo — group dinner', organizer: organizer.publicKey(),
    deadline: now + 600, participants: splitEqual(30, ['Budi', 'Sari', 'Andi']),
  };
  // Pool B deadline is anchored at start so the wait overlaps Pool A's work.
  const poolB: PoolConfig = {
    v: 1, title: 'Judge demo — trip cancelled', organizer: organizer.publicKey(),
    deadline: Math.floor(t0 / 1000) + 48, participants: splitEqual(10, ['Dedi']),
  };
  emit('jPoolA', 'ok');
  emit('jPoolB', 'run');

  const branchA = (async () => {
    emit('jPayA', 'run');
    const payments = await Promise.all(
      payersA.map((kp, i) => payShare(kp, poolA, poolA.participants[i].amount)),
    );
    const locked = await waitLocked(poolA, 3);
    emit('jPayA', 'ok', { hashes: payments.map((p) => p.hash) });

    emit('jEarlyRefund', 'run');
    const budis = locked.find((b) => b.sponsor === payersA[0].publicKey()) ?? locked[0];
    await expectProtocolRejection('Early refund', () => refundShare(payersA[0], budis.id));
    emit('jEarlyRefund', 'ok', { note: 'rejected' });

    emit('jClaim', 'run');
    const claimHash = await claimAll(organizer, locked.map((b) => b.id));
    await waitLocked(poolA, 0);
    emit('jClaim', 'ok', { hashes: [claimHash] });
    return { paymentsA: payments.map((p) => p.hash), claimA: claimHash };
  })();

  const branchB = (async () => {
    const payment = await payShare(dedi, poolB, poolB.participants[0].amount);
    const lockedBefore = await waitLocked(poolB, 1);
    emit('jPoolB', 'ok', { hashes: [payment.hash] });

    emit('jWait', 'run');
    const waitMs = poolB.deadline * 1000 - Date.now() + 3000; // +3s ledger slack
    if (waitMs > 0) await sleep(waitMs);
    emit('jWait', 'ok');

    emit('jLateClaim', 'run');
    await expectProtocolRejection('Late organizer claim', () =>
      claimAll(organizer, lockedBefore.map((b) => b.id)));
    emit('jLateClaim', 'ok', { note: 'rejected' });

    emit('jRefund', 'run');
    const refundHash = await refundShare(dedi, lockedBefore[0].id);
    await waitLocked(poolB, 0);
    emit('jRefund', 'ok', { hashes: [refundHash] });
    return { paymentB: payment.hash, refundB: refundHash };
  })();

  const [a, b] = await Promise.all([branchA, branchB]);
  return {
    elapsedMs: Date.now() - t0,
    organizer: organizer.publicKey(),
    poolA, poolB,
    hashes: { ...a, ...b },
  };
}
