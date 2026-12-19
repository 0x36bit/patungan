// Pool config: encoded into the URL hash so a patungan link is self-contained.
// No server, no database — Horizon testnet is the source of truth for money state.

export interface Participant {
  name: string;
  amount: string; // pool asset units, 7-decimal string
}

export type PoolAsset = 'XLM' | 'USDC';

export interface PoolConfig {
  v: 1;
  title: string;
  organizer: string; // Stellar public key (G...)
  deadline: number; // unix seconds (second component carries the pool fingerprint)
  participants: Participant[];
  /** Settlement asset. Absent on pre-USDC links = XLM. */
  asset?: PoolAsset;
  /** Random 8-hex pool id: encoded in the deadline's second component and in
   *  payment memos so two pools from one organizer cannot cross-match. */
  pid?: string;
}

export function poolAssetCode(pool: PoolConfig): PoolAsset {
  return pool.asset === 'USDC' ? 'USDC' : 'XLM';
}

/** Random pool id (not a security primitive — a matching fingerprint). */
export function newPoolPid(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Encode the pid into the deadline's second component. The UI deadline input
 * has minute precision, so the seconds are free: two pools created for the
 * same minute/organizer/amounts now differ in their on-chain predicate
 * deadline, and fetchLockedBalances matches that deadline exactly.
 */
export function applyPoolFingerprint(pool: PoolConfig): PoolConfig {
  if (!pool.pid) return pool;
  const second = parseInt(pool.pid.slice(0, 2), 16) % 60;
  const deadline = Math.floor(pool.deadline / 60) * 60 + second;
  return { ...pool, deadline };
}

/** On-chain memo tying a payment tx to its pool (<= 28 bytes by construction). */
export function poolMemo(pool: PoolConfig, action = 'pay'): string {
  return pool.pid ? `ptg:${pool.pid}:${action}` : `patungan:${pool.title}`;
}

export function normalizeAmount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Nominal tidak valid: ${n}`);
  return n.toFixed(7);
}

/** Split a total equally; remainder stroops go to the first participants so the sum is exact. */
export function splitEqual(totalXlm: number, names: string[]): Participant[] {
  const clean = names.map((s) => s.trim()).filter(Boolean);
  if (clean.length === 0) throw new Error('Minimal satu peserta');
  const totalStroops = Math.round(totalXlm * 1e7);
  if (totalStroops < clean.length) throw new Error('Total terlalu kecil untuk dibagi');
  const base = Math.floor(totalStroops / clean.length);
  let remainder = totalStroops - base * clean.length;
  return clean.map((name) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { name, amount: ((base + extra) / 1e7).toFixed(7) };
  });
}

export function poolTotal(pool: PoolConfig): number {
  return pool.participants.reduce((sum, p) => sum + Number(p.amount), 0);
}

export function validatePool(pool: PoolConfig): string[] {
  const errors: string[] = [];
  if (!pool.title.trim()) errors.push('Judul kosong');
  if (!/^G[A-Z2-7]{55}$/.test(pool.organizer)) errors.push('Alamat organizer bukan public key Stellar');
  if (!Number.isFinite(pool.deadline) || pool.deadline <= 0) errors.push('Deadline tidak valid');
  if (pool.asset !== undefined && pool.asset !== 'XLM' && pool.asset !== 'USDC') errors.push('Aset tidak didukung');
  if (pool.pid !== undefined && !/^[0-9a-f]{8}$/.test(pool.pid)) errors.push('Pool id tidak valid');
  if (pool.participants.length === 0) errors.push('Tidak ada peserta');
  const seen = new Set<string>();
  for (const p of pool.participants) {
    if (!p.name.trim()) errors.push('Nama peserta kosong');
    if (seen.has(p.name)) errors.push(`Nama peserta duplikat: ${p.name}`);
    seen.add(p.name);
    if (!(Number(p.amount) > 0)) errors.push(`Nominal ${p.name} tidak valid`);
  }
  return errors;
}

function b64urlEncode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(data: string): string {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodePool(pool: PoolConfig): string {
  return b64urlEncode(JSON.stringify(pool));
}

export function decodePool(data: string): PoolConfig | null {
  try {
    const pool = JSON.parse(b64urlDecode(data)) as PoolConfig;
    if (pool.v !== 1 || validatePool(pool).length > 0) return null;
    return pool;
  } catch {
    return null;
  }
}

/** Stable short id for localStorage keys (not a security primitive). */
export function poolId(pool: PoolConfig): string {
  const text = JSON.stringify(pool);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  return ((h1 >>> 0).toString(16) + (h2 >>> 0).toString(16)).slice(0, 12);
}

export type Locale = 'en' | 'id';

export function formatAmount(amount: string | number, asset: PoolAsset = 'XLM', lang: Locale = 'en'): string {
  const n = Number(amount);
  return n.toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', { maximumFractionDigits: 7 }) + ' ' + asset;
}

export function formatXlm(amount: string | number, lang: Locale = 'en'): string {
  return formatAmount(amount, 'XLM', lang);
}

export function formatDeadline(unixSeconds: number, lang: Locale = 'en'): string {
  return new Date(unixSeconds * 1000).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit',
  });
}

export function countdownLabel(deadline: number, now = Date.now(), lang: Locale = 'en'): string {
  const diff = deadline * 1000 - now;
  if (diff <= 0) return lang === 'id' ? 'deadline lewat' : 'deadline passed';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return lang === 'id' ? `${mins} menit lagi` : `${mins} min left`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return lang === 'id' ? `${hours} jam ${mins % 60} menit lagi` : `${hours}h ${mins % 60}m left`;
  return lang === 'id' ? `${Math.floor(hours / 24)} hari lagi` : `${Math.floor(hours / 24)} days left`;
}

/** True when locked funds cover the full target (app-level all-or-refund gate). */
export function isFullyFunded(pool: PoolConfig, lockedAmounts: string[]): boolean {
  const lockedStroops = lockedAmounts.reduce((s, a) => s + Math.round(Number(a) * 1e7), 0);
  const targetStroops = pool.participants.reduce((s, p) => s + Math.round(Number(p.amount) * 1e7), 0);
  return lockedStroops >= targetStroops;
}
