// Pool config: encoded into the URL hash so a patungan link is self-contained.
// No server, no database — Horizon testnet is the source of truth for money state.

export interface Participant {
  name: string;
  amount: string; // XLM, 7-decimal string
}

export interface PoolConfig {
  v: 1;
  title: string;
  organizer: string; // Stellar public key (G...)
  deadline: number; // unix seconds
  participants: Participant[];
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

export function formatXlm(amount: string | number): string {
  const n = Number(amount);
  return n.toLocaleString('id-ID', { maximumFractionDigits: 7 }) + ' XLM';
}

export function formatDeadline(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit',
  });
}

export function countdownLabel(deadline: number, now = Date.now()): string {
  const diff = deadline * 1000 - now;
  if (diff <= 0) return 'deadline lewat';
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins} menit lagi`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours} jam ${mins % 60} menit lagi`;
  return `${Math.floor(hours / 24)} hari lagi`;
}
