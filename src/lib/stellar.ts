// Stellar TESTNET only. The all-or-refund rule is enforced by claimable-balance
// predicates at protocol level, not by this app:
//   organizer can claim  BEFORE deadline
//   payer can refund     NOT BEFORE deadline (i.e. after it passes)
import {
  Account, Asset, Claimant, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import type { PoolConfig } from './pool.ts';

export const HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const NETWORK_PASSPHRASE = Networks.TESTNET;
const server = new Horizon.Server(HORIZON_URL);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Horizon testnet reads are occasionally flaky; retry reads, never blind-retry a rejected tx. */
async function withRetry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; await sleep(1500 * (i + 1)); }
  }
  throw last;
}

export function newDemoKeypair(): Keypair {
  return Keypair.random();
}

export async function fundWithFriendbot(publicKey: string): Promise<void> {
  await withRetry(async () => {
    const res = await fetch(`https://friendbot.stellar.org?addr=${encodeURIComponent(publicKey)}`);
    if (!res.ok && res.status !== 400) throw new Error(`Friendbot ${res.status}`);
    // 400 usually means already funded — fine.
  });
}

export async function accountExists(publicKey: string): Promise<boolean> {
  try {
    await withRetry(() => server.loadAccount(publicKey), 3);
    return true;
  } catch {
    return false;
  }
}

export async function xlmBalance(publicKey: string): Promise<string | null> {
  try {
    const acct = await withRetry(() => server.loadAccount(publicKey), 3);
    return acct.balances.find((b) => b.asset_type === 'native')?.balance ?? '0';
  } catch {
    return null;
  }
}

/** The two claimants that encode the whole patungan rule. Exported for tests. */
export function patunganClaimants(organizer: string, payer: string, deadline: number): Claimant[] {
  return [
    new Claimant(organizer, Claimant.predicateBeforeAbsoluteTime(String(deadline))),
    new Claimant(payer, Claimant.predicateNot(Claimant.predicateBeforeAbsoluteTime(String(deadline)))),
  ];
}

async function submit(kp: Keypair, ops: ReturnType<typeof Operation.createClaimableBalance>[], memoText?: string): Promise<string> {
  const account = await withRetry(() => server.loadAccount(kp.publicKey()));
  const builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) builder.addOperation(op);
  if (memoText) builder.addMemo(Memo.text(memoText.slice(0, 28)));
  const tx = builder.setTimeout(180).build();
  tx.sign(kp);
  const res = await withRetry(async () => {
    try {
      return await server.submitTransaction(tx);
    } catch (e: unknown) {
      // A real protocol rejection carries extras — surface it, do not retry.
      if ((e as { response?: { data?: { extras?: unknown } } })?.response?.data?.extras) throw e;
      throw e;
    }
  }, 3);
  return res.hash;
}

export interface LockedBalance {
  id: string;
  amount: string;
  sponsor: string; // payer account that created it
}

/** Read currently-locked claimable balances for this pool straight from Horizon. */
export async function fetchLockedBalances(pool: PoolConfig): Promise<LockedBalance[]> {
  const url = `${HORIZON_URL}/claimable_balances?claimant=${pool.organizer}&limit=200`;
  const json = await withRetry(async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Horizon ${res.status}`);
    return res.json();
  });
  const records: Array<Record<string, any>> = json?._embedded?.records ?? [];
  return records
    .filter((r) => r.asset === 'native')
    .filter((r) => {
      const claimants: Array<Record<string, any>> = r.claimants ?? [];
      const org = claimants.find((c) => c.destination === pool.organizer);
      const payer = claimants.find((c) => c.destination !== pool.organizer);
      // Horizon renders abs_before as ISO time; the epoch is in abs_before_epoch.
      return (
        Number(org?.predicate?.abs_before_epoch) === pool.deadline &&
        Number(payer?.predicate?.not?.abs_before_epoch) === pool.deadline
      );
    })
    .map((r) => ({ id: r.id as string, amount: r.amount as string, sponsor: r.sponsor as string }));
}

/** Match locked balances to participants (greedy by exact amount, each balance used once). */
export function matchParticipants(
  pool: PoolConfig,
  locked: LockedBalance[],
): Map<string, LockedBalance> {
  const used = new Set<string>();
  const matched = new Map<string, LockedBalance>();
  for (const p of pool.participants) {
    const hit = locked.find((b) => !used.has(b.id) && Number(b.amount) === Number(p.amount));
    if (hit) {
      used.add(hit.id);
      matched.set(p.name, hit);
    }
  }
  return matched;
}

/** Payer locks their share. Returns tx hash + claimable balance id. */
export async function payShare(
  payer: Keypair,
  pool: PoolConfig,
  amount: string,
): Promise<{ hash: string; balanceId: string | null }> {
  const hash = await submit(
    payer,
    [Operation.createClaimableBalance({
      asset: Asset.native(),
      amount,
      claimants: patunganClaimants(pool.organizer, payer.publicKey(), pool.deadline),
    })],
    `patungan:${pool.title}`,
  );
  let balanceId: string | null = null;
  for (let i = 0; i < 5 && !balanceId; i++) {
    const locked = await fetchLockedBalances(pool).catch(() => []);
    balanceId = locked.find((b) => b.sponsor === payer.publicKey() && Number(b.amount) === Number(amount))?.id ?? null;
    if (!balanceId) await sleep(2000);
  }
  return { hash, balanceId };
}

/** Organizer claims every locked balance in one transaction (only valid before deadline). */
export async function claimAll(organizer: Keypair, balanceIds: string[]): Promise<string> {
  if (balanceIds.length === 0) throw new Error('Belum ada dana terkunci untuk diklaim');
  return submit(
    organizer,
    balanceIds.map((balanceId) => Operation.claimClaimableBalance({ balanceId })),
    'patungan:claim',
  );
}

/** Payer takes their own share back (only valid after deadline — protocol enforced). */
export async function refundShare(payer: Keypair, balanceId: string): Promise<string> {
  return submit(payer, [Operation.claimClaimableBalance({ balanceId })], 'patungan:refund');
}

/**
 * SEP-7 tx URI a Stellar wallet can sign to pay a share into escrow.
 * Source account / sequence / refund-claimant are `replace` fields the wallet fills in.
 * Wallet support for replace varies, so the app also offers the in-browser demo payer.
 */
export function sep7PayUri(pool: PoolConfig, amount: string): string {
  const placeholder = new Account(pool.organizer, '0');
  const tx = new TransactionBuilder(placeholder, { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.createClaimableBalance({
      asset: Asset.native(),
      amount,
      claimants: patunganClaimants(pool.organizer, pool.organizer, pool.deadline),
    }))
    .addMemo(Memo.text(`patungan:${pool.title}`.slice(0, 28)))
    .setTimeout(0)
    .build();
  const params = new URLSearchParams({
    xdr: tx.toXDR(),
    replace:
      'sourceAccount:Akun pembayar;seqNum:Nomor urut;' +
      'operations[0].createClaimableBalance.claimants[1].destination:Akun pembayar (refund)',
    msg: `Patungan: ${pool.title}`,
    network_passphrase: NETWORK_PASSPHRASE,
  });
  return `web+stellar:tx?${params.toString()}`;
}

export function explorerTxUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function explorerAccountUrl(publicKey: string): string {
  return `https://stellar.expert/explorer/testnet/account/${publicKey}`;
}

/** Human-readable protocol rejection, e.g. claiming at the wrong side of the deadline. */
export function describeTxError(e: unknown): string {
  const codes = (e as { response?: { data?: { extras?: { result_codes?: { operations?: string[]; transaction?: string } } } } })
    ?.response?.data?.extras?.result_codes;
  const op = codes?.operations?.join(', ');
  if (op?.includes('op_cannot_claim')) {
    return 'Ditolak protokol Stellar: belum/sudah lewat deadline untuk aksi ini (op_cannot_claim).';
  }
  if (op) return `Transaksi ditolak: ${op}`;
  if (codes?.transaction) return `Transaksi ditolak: ${codes.transaction}`;
  return e instanceof Error ? e.message : String(e);
}
