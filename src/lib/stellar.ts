// Stellar TESTNET only. The all-or-refund rule is enforced by claimable-balance
// predicates at protocol level, not by this app:
//   organizer can claim  BEFORE deadline
//   payer can refund     NOT BEFORE deadline (i.e. after it passes)
import {
  Account, Asset, Claimant, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder,
} from '@stellar/stellar-sdk';
import { poolAssetCode, poolMemo, type PoolConfig } from './pool.ts';

export const HORIZON_URL = 'https://horizon-testnet.stellar.org';
/** Circle's USDC issuer on Stellar TESTNET (developers.circle.com). Testnet only. */
export const USDC_TESTNET_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
export const CIRCLE_FAUCET_URL = 'https://faucet.circle.com/';

export function poolAsset(pool: PoolConfig): Asset {
  return poolAssetCode(pool) === 'USDC'
    ? new Asset('USDC', USDC_TESTNET_ISSUER)
    : Asset.native();
}

/** How Horizon names the pool asset in claimable_balances records. */
export function horizonAssetId(pool: PoolConfig): string {
  return poolAssetCode(pool) === 'USDC' ? `USDC:${USDC_TESTNET_ISSUER}` : 'native';
}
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

/** Stellar text memos cap at 28 BYTES — truncate UTF-8 safely (long/emoji titles). */
export function truncateMemo(text: string): string {
  const enc = new TextEncoder();
  if (enc.encode(text).length <= 28) return text;
  let out = '';
  for (const ch of text) {
    if (enc.encode(out + ch).length > 28) break;
    out += ch;
  }
  return out;
}

type AnyOp = ReturnType<
  | typeof Operation.createClaimableBalance
  | typeof Operation.claimClaimableBalance
  | typeof Operation.changeTrust
  | typeof Operation.pathPaymentStrictReceive
>;

/** Build an unsigned tx for a source account (demo keypair or Freighter signs it). */
export async function buildUnsignedTx(source: string, ops: AnyOp[], memoText?: string): Promise<string> {
  const account = await withRetry(() => server.loadAccount(source));
  const builder = new TransactionBuilder(account, { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of ops) builder.addOperation(op);
  if (memoText) builder.addMemo(Memo.text(truncateMemo(memoText)));
  return builder.setTimeout(180).build().toXDR();
}

/** Submit an already-signed tx XDR (e.g. signed in Freighter). Returns tx hash. */
export async function submitSignedTx(signedXdr: string): Promise<string> {
  const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  let res;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await server.submitTransaction(tx);
      break;
    } catch (e: unknown) {
      // A real protocol rejection carries extras — surface it, never retry it.
      // Only transient network failures (no extras) get up to 2 retries.
      const hasExtras = Boolean(
        (e as { response?: { data?: { extras?: unknown } } })?.response?.data?.extras,
      );
      if (hasExtras || attempt >= 2) throw e;
      await sleep(1500 * (attempt + 1));
    }
  }
  return res.hash;
}

async function submit(kp: Keypair, ops: AnyOp[], memoText?: string): Promise<string> {
  const xdr = await buildUnsignedTx(kp.publicKey(), ops, memoText);
  const tx = TransactionBuilder.fromXDR(xdr, NETWORK_PASSPHRASE);
  tx.sign(kp);
  return submitSignedTx(tx.toXDR());
}

export interface LockedBalance {
  id: string;
  amount: string;
  sponsor: string; // payer account that created it
}

/** Pure filter: Horizon records -> this pool's locked balances (unit-tested). */
export function filterLockedRecords(
  records: Array<Record<string, any>>,
  pool: PoolConfig,
): LockedBalance[] {
  return records
    .filter((r) => r.asset === horizonAssetId(pool))
    .filter((r) => {
      const claimants: Array<Record<string, any>> = r.claimants ?? [];
      if (claimants.length !== 2) return false;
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

/** Read currently-locked claimable balances for this pool straight from Horizon. */
export async function fetchLockedBalances(pool: PoolConfig): Promise<LockedBalance[]> {
  // Follow pagination (busy organizers can exceed one 200-record page),
  // capped at 5 pages so a pathological account cannot hang the board.
  let url: string | null = `${HORIZON_URL}/claimable_balances?claimant=${pool.organizer}&limit=200`;
  const all: Array<Record<string, any>> = [];
  for (let page = 0; url && page < 5; page++) {
    const json: any = await withRetry(async () => {
      const res = await fetch(url as string);
      if (!res.ok) throw new Error(`Horizon ${res.status}`);
      return res.json();
    });
    const records: Array<Record<string, any>> = json?._embedded?.records ?? [];
    all.push(...records);
    url = records.length === 200 ? (json?._links?.next?.href ?? null) : null;
  }
  return filterLockedRecords(all, pool);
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

/** Trustline + balance of the pool asset for an account (XLM: always trusted). */
export async function assetBalance(
  publicKey: string,
  pool: PoolConfig,
): Promise<{ hasTrustline: boolean; balance: string }> {
  const acct = await withRetry(() => server.loadAccount(publicKey), 3);
  if (poolAssetCode(pool) === 'XLM') {
    return { hasTrustline: true, balance: acct.balances.find((b) => b.asset_type === 'native')?.balance ?? '0' };
  }
  const line = acct.balances.find(
    (b) => 'asset_code' in b && b.asset_code === 'USDC' && b.asset_issuer === USDC_TESTNET_ISSUER,
  );
  return { hasTrustline: Boolean(line), balance: line?.balance ?? '0' };
}

/** XLM cost to buy `amount` USDC on the testnet DEX right now (strict-receive path). */
export async function quoteUsdcSwapXlm(amount: string): Promise<string | null> {
  try {
    const url = `${HORIZON_URL}/paths/strict-receive?source_assets=native`
      + `&destination_asset_type=credit_alphanum4&destination_asset_code=USDC`
      + `&destination_asset_issuer=${USDC_TESTNET_ISSUER}&destination_amount=${amount}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    return json?._embedded?.records?.[0]?.source_amount ?? null;
  } catch {
    return null;
  }
}

/**
 * Ops for a payer locking their share. USDC pools: if the payer holds enough
 * USDC it locks directly; with autoSwap (demo accounts) one atomic tx adds
 * the trustline, buys the exact USDC amount with testnet XLM on the DEX
 * (strict-receive, sendMax = quote + 10%), then locks it in escrow.
 */
export async function payOps(
  payer: string,
  pool: PoolConfig,
  amount: string,
  opts: { autoSwap?: boolean } = {},
): Promise<AnyOp[]> {
  const lock = Operation.createClaimableBalance({
    asset: poolAsset(pool),
    amount,
    claimants: patunganClaimants(pool.organizer, payer, pool.deadline),
  });
  if (poolAssetCode(pool) === 'XLM') return [lock];
  const { hasTrustline, balance } = await assetBalance(payer, pool);
  if (hasTrustline && Number(balance) >= Number(amount)) return [lock];
  if (!opts.autoSwap) {
    throw new Error(`USDC_INSUFFICIENT: need ${amount} USDC (testnet), have ${balance}. `
      + `Add a USDC trustline and fund it via ${CIRCLE_FAUCET_URL} (Stellar Testnet), then retry.`);
  }
  const quote = await quoteUsdcSwapXlm(amount);
  const sendMax = quote
    ? (Number(quote) * 1.1).toFixed(7)
    : (Number(amount) * 2).toFixed(7); // testnet fallback cap if the path quote is down
  const ops: AnyOp[] = [];
  if (!hasTrustline) ops.push(Operation.changeTrust({ asset: poolAsset(pool) }));
  ops.push(Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(),
    sendMax,
    destination: payer,
    destAsset: poolAsset(pool),
    destAmount: amount,
    path: [],
  }));
  ops.push(lock);
  return ops;
}

/** Payer locks their share. Returns tx hash + claimable balance id. */
export async function payShare(
  payer: Keypair,
  pool: PoolConfig,
  amount: string,
  opts: { autoSwap?: boolean } = {},
): Promise<{ hash: string; balanceId: string | null }> {
  const ops = await payOps(payer.publicKey(), pool, amount, opts);
  const hash = await submit(payer, ops, poolMemo(pool));
  let balanceId: string | null = null;
  for (let i = 0; i < 5 && !balanceId; i++) {
    const locked = await fetchLockedBalances(pool).catch(() => []);
    balanceId = locked.find((b) => b.sponsor === payer.publicKey() && Number(b.amount) === Number(amount))?.id ?? null;
    if (!balanceId) await sleep(2000);
  }
  return { hash, balanceId };
}

/** Ops for the organizer claiming; USDC claim prepends a trustline if missing. */
export async function claimOps(
  organizer: string,
  balanceIds: string[],
  pool?: PoolConfig,
): Promise<AnyOp[]> {
  if (balanceIds.length === 0) throw new Error('Belum ada dana terkunci untuk diklaim');
  const ops: AnyOp[] = [];
  if (pool && poolAssetCode(pool) === 'USDC') {
    const { hasTrustline } = await assetBalance(organizer, pool).catch(() => ({ hasTrustline: false, balance: '0' }));
    if (!hasTrustline) ops.push(Operation.changeTrust({ asset: poolAsset(pool) }));
  }
  ops.push(...balanceIds.map((balanceId) => Operation.claimClaimableBalance({ balanceId })));
  return ops;
}

/** Organizer claims every locked balance in one transaction (only valid before deadline). */
export async function claimAll(organizer: Keypair, balanceIds: string[], pool?: PoolConfig): Promise<string> {
  const ops = await claimOps(organizer.publicKey(), balanceIds, pool);
  return submit(organizer, ops, pool ? poolMemo(pool, 'claim') : 'patungan:claim');
}

export function refundOps(balanceId: string): AnyOp[] {
  return [Operation.claimClaimableBalance({ balanceId })];
}

/** Payer takes their own share back (only valid after deadline — protocol enforced). */
export async function refundShare(payer: Keypair, balanceId: string): Promise<string> {
  return submit(payer, refundOps(balanceId), 'patungan:refund');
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
      asset: poolAsset(pool),
      amount,
      claimants: patunganClaimants(pool.organizer, pool.organizer, pool.deadline),
    }))
    .addMemo(Memo.text(truncateMemo(poolMemo(pool))))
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
export function isCannotClaim(e: unknown): boolean {
  const codes = (e as { response?: { data?: { extras?: { result_codes?: { operations?: string[] } } } } })
    ?.response?.data?.extras?.result_codes;
  return Boolean(codes?.operations?.some((c) => c.includes('op_cannot_claim')));
}

export function describeTxError(e: unknown, lang: 'en' | 'id' = 'en'): string {
  const codes = (e as { response?: { data?: { extras?: { result_codes?: { operations?: string[]; transaction?: string } } } } })
    ?.response?.data?.extras?.result_codes;
  const op = codes?.operations?.join(', ');
  if (op?.includes('op_cannot_claim')) {
    return lang === 'id'
      ? 'Ditolak protokol Stellar: belum/sudah lewat deadline untuk aksi ini (op_cannot_claim).'
      : 'Rejected by the Stellar protocol: wrong side of the deadline for this action (op_cannot_claim).';
  }
  if (op?.includes('op_no_trust')) {
    return lang === 'id'
      ? 'Akun belum punya trustline USDC testnet — tambahkan trustline lalu coba lagi.'
      : 'Account has no testnet USDC trustline yet — add the trustline, then retry.';
  }
  if (op?.includes('op_underfunded') || op?.includes('op_line_full')) {
    return lang === 'id'
      ? 'Saldo tidak cukup untuk transaksi ini (cek saldo aset patungan).'
      : 'Insufficient balance for this transaction (check the pool asset balance).';
  }
  if (op) return lang === 'id' ? `Transaksi ditolak: ${op}` : `Transaction rejected: ${op}`;
  if (codes?.transaction) return lang === 'id' ? `Transaksi ditolak: ${codes.transaction}` : `Transaction rejected: ${codes.transaction}`;
  return e instanceof Error ? e.message : String(e);
}
