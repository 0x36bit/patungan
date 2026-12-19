import './style.css';
import QRCode from 'qrcode';
import { Keypair } from '@stellar/stellar-sdk';
import {
  countdownLabel, decodePool, encodePool, formatDeadline, formatXlm,
  normalizeAmount, poolId, poolTotal, splitEqual, validatePool,
  type PoolConfig,
} from './lib/pool.ts';
import {
  claimAll, describeTxError, explorerAccountUrl, explorerTxUrl,
  fetchLockedBalances, fundWithFriendbot, matchParticipants, newDemoKeypair,
  payShare, refundShare, sep7PayUri, type LockedBalance,
} from './lib/stellar.ts';

// ---------- tiny DOM helpers ----------
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let toastTimer = 0;
function toast(message: string, isError = false) {
  let box = document.querySelector<HTMLDivElement>('.toast');
  if (!box) { box = el('div', 'toast'); document.body.append(box); }
  box.textContent = message;
  box.className = 'toast show' + (isError ? ' error' : '');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box!.classList.remove('show'), 5200);
}

// ---------- local demo state (testnet keys only, this browser only) ----------
interface TxRecord { label: string; hash: string; at: number }
const ls = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};
const orgSecretKey = (id: string) => `patungan:org:${id}`;
const payerSecretKey = (id: string, name: string) => `patungan:payer:${id}:${name}`;
const txKey = (id: string) => `patungan:tx:${id}`;
function loadTxs(id: string): TxRecord[] {
  try { return JSON.parse(ls.get(txKey(id)) ?? '[]') as TxRecord[]; } catch { return []; }
}
function recordTx(id: string, label: string, hash: string) {
  const txs = loadTxs(id);
  txs.unshift({ label, hash, at: Date.now() });
  ls.set(txKey(id), JSON.stringify(txs.slice(0, 50)));
}

// ---------- page skeleton ----------
const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
<header class="top">
  <div class="coin" aria-hidden="true">P</div>
  <div class="brand">Patungan<small>split bill grup · refund otomatis · Stellar</small></div>
  <div class="badge-testnet">Stellar Testnet — uang demo</div>
</header>
<section class="hero">
  <h1>Patungan tanpa nalangin, <span class="hl">tanpa uang nyangkut.</span></h1>
  <p>Tiap peserta mengunci bagiannya di <b>claimable balance</b> Stellar dengan deadline.
  Target tercapai, organizer klaim sebelum deadline. Target gagal, tiap pembayar menarik
  kembali uangnya sendiri setelah deadline — ditegakkan protokol Stellar, bukan janji aplikasi,
  dan organizer tidak pernah memegang dana peserta.</p>
</section>
<section class="steps" aria-label="Cara kerja">
  <div class="step"><span class="no">01</span><b>Buat patungan</b><span>Judul, total, peserta, deadline. Dapat link status publik buat grup WhatsApp.</span></div>
  <div class="step"><span class="no">02</span><b>Peserta bayar ke escrow</b><span>Scan QR / buka link, bayar bagian masing-masing. Dana terkunci, terlihat semua orang di Horizon.</span></div>
  <div class="step"><span class="no">03</span><b>Klaim atau refund</b><span>Organizer hanya bisa klaim sebelum deadline. Lewat deadline, giliran pembayar refund sendiri.</span></div>
</section>
<main class="grid">
  <section class="card" id="create-card" aria-label="Buat patungan"></section>
  <section id="board" aria-label="Status patungan"></section>
</main>
<footer>
  Demo hackathon di Stellar <b>testnet</b> — XLM di sini tidak bernilai, akun demo didanai Friendbot.
  Jangan pernah memasukkan secret key akun berisi dana asli. Mekanisme: claimable balance dengan
  predicate <span class="mono">before_absolute_time(deadline)</span> untuk organizer dan
  <span class="mono">not(before_absolute_time(deadline))</span> untuk pembayar.
</footer>`;

// ---------- create form ----------
function renderCreate() {
  const card = document.querySelector<HTMLElement>('#create-card')!;
  const defaultDeadline = new Date(Date.now() + 60 * 60 * 1000);
  defaultDeadline.setSeconds(0, 0);
  const localValue = new Date(defaultDeadline.getTime() - defaultDeadline.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 16);
  card.innerHTML = `
    <h2>Buat patungan</h2>
    <p class="sub">Isi sekali, dapat link. Statusnya dibaca langsung dari blockchain, bukan dari server kami.</p>
    <label for="f-title">Judul</label>
    <input id="f-title" value="Makan bareng" maxlength="60" />
    <div class="row2">
      <div>
        <label for="f-total">Total (XLM testnet)</label>
        <input id="f-total" type="number" min="0.1" step="0.1" value="40" />
      </div>
      <div>
        <label for="f-deadline">Deadline klaim</label>
        <input id="f-deadline" type="datetime-local" value="${localValue}" />
      </div>
    </div>
    <div class="chips" role="group" aria-label="Deadline cepat">
      <button type="button" class="chip" data-mins="5">5 menit (demo refund)</button>
      <button type="button" class="chip" data-mins="60">1 jam</button>
      <button type="button" class="chip" data-mins="1440">Besok</button>
    </div>
    <label for="f-names">Peserta — satu nama per baris, dibagi rata</label>
    <textarea id="f-names">Budi
Sari
Andi
Rina</textarea>
    <div class="hint" id="split-hint"></div>
    <label for="f-organizer">Alamat organizer (opsional)</label>
    <input id="f-organizer" class="mono" placeholder="Kosongkan = akun demo testnet dibuatkan" autocomplete="off" />
    <div class="hint">Kalau dikosongkan, browser membuat akun demo testnet (Friendbot) dan menyimpan secret-nya hanya di browser ini, supaya tombol Klaim langsung jalan.</div>
    <button class="btn primary" id="f-create">Buat link patungan</button>`;

  const hint = card.querySelector<HTMLDivElement>('#split-hint')!;
  const updateHint = () => {
    const total = Number(card.querySelector<HTMLInputElement>('#f-total')!.value);
    const names = card.querySelector<HTMLTextAreaElement>('#f-names')!.value.split('\n').filter((s) => s.trim());
    hint.textContent = names.length && total > 0
      ? `${names.length} peserta × ${formatXlm(total / names.length)} per orang`
      : '';
  };
  card.addEventListener('input', updateHint);
  updateHint();

  card.querySelectorAll<HTMLButtonElement>('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const mins = Number(chip.dataset.mins);
      const when = new Date(Date.now() + mins * 60000);
      when.setSeconds(0, 0);
      card.querySelector<HTMLInputElement>('#f-deadline')!.value =
        new Date(when.getTime() - when.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
  });

  card.querySelector<HTMLButtonElement>('#f-create')!.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin">◌</span> Menyiapkan…';
    try {
      const title = card.querySelector<HTMLInputElement>('#f-title')!.value.trim();
      const total = Number(card.querySelector<HTMLInputElement>('#f-total')!.value);
      const names = card.querySelector<HTMLTextAreaElement>('#f-names')!.value.split('\n');
      const deadline = Math.floor(new Date(card.querySelector<HTMLInputElement>('#f-deadline')!.value).getTime() / 1000);
      let organizer = card.querySelector<HTMLInputElement>('#f-organizer')!.value.trim();
      let demoSecret: string | null = null;
      if (!organizer) {
        const kp = newDemoKeypair();
        organizer = kp.publicKey();
        demoSecret = kp.secret();
        await fundWithFriendbot(organizer);
      }
      const pool: PoolConfig = { v: 1, title, organizer, deadline, participants: splitEqual(total, names) };
      const errors = validatePool(pool);
      if (errors.length) throw new Error(errors.join('; '));
      if (demoSecret) ls.set(orgSecretKey(poolId(pool)), demoSecret);
      location.hash = `p=${encodePool(pool)}`;
      toast('Patungan dibuat. Bagikan link-nya ke grup.');
      document.querySelector('#board')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      toast(describeTxError(e), true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buat link patungan';
    }
  });
}

// ---------- pool board ----------
let currentPool: PoolConfig | null = null;
let lockedCache: LockedBalance[] = [];
let refreshTimer = 0;

function poolFromHash(): PoolConfig | null {
  const match = location.hash.match(/p=([A-Za-z0-9_-]+)/);
  return match ? decodePool(match[1]) : null;
}

async function renderBoard() {
  const board = document.querySelector<HTMLElement>('#board')!;
  const pool = poolFromHash();
  currentPool = pool;
  window.clearInterval(refreshTimer);
  if (!pool) {
    board.innerHTML = `<div class="empty"><b>Belum ada patungan dibuka</b>
      Buat patungan di sebelah kiri, atau buka link patungan yang dibagikan organizer.
      Status pembayaran tampil di sini, dibaca langsung dari Horizon testnet.</div>`;
    return;
  }
  const id = poolId(pool);
  const expired = Date.now() / 1000 >= pool.deadline;
  const shareUrl = `${location.origin}${location.pathname}#p=${encodePool(pool)}`;
  board.innerHTML = `
  <div class="receipt">
    <div class="shop">
      <div class="t">${esc(pool.title)}</div>
      <div class="m">organizer <a class="mono" href="${explorerAccountUrl(pool.organizer)}" target="_blank" rel="noreferrer">${pool.organizer.slice(0, 6)}…${pool.organizer.slice(-4)}</a>
      · deadline ${formatDeadline(pool.deadline)} (<span id="countdown">${countdownLabel(pool.deadline)}</span>)</div>
    </div>
    <div class="dash"></div>
    <div class="progress-wrap">
      <div class="progress-label"><span id="collected-label">Memuat status dari Horizon…</span><span>target ${formatXlm(poolTotal(pool))}</span></div>
      <div class="progress" role="progressbar" aria-label="Dana terkunci"><div id="progress-bar"></div></div>
    </div>
    <div id="participants"></div>
    <div class="total-row"><span>Total patungan</span><span class="mono">${formatXlm(poolTotal(pool))}</span></div>
    <div class="share-row">
      <input readonly value="${esc(shareUrl)}" aria-label="Link patungan" id="share-url" />
      <button class="btn ghost small" id="copy-link">Salin link</button>
      <a class="btn ghost small" style="text-decoration:none" target="_blank" rel="noreferrer"
         href="https://wa.me/?text=${encodeURIComponent(`Patungan "${pool.title}" — bayar bagianmu di sini: ${shareUrl}`)}">Kirim ke WhatsApp</a>
      <button class="btn ghost small" id="refresh">↻ Refresh status</button>
    </div>
    <div class="panel" id="organizer-panel">
      <h3>Organizer — klaim dana</h3>
      <p>${expired
        ? 'Deadline sudah lewat: organizer tidak bisa klaim lagi. Dana yang terkunci sekarang hanya bisa ditarik kembali oleh masing-masing pembayar (tombol Refund di baris peserta).'
        : 'Klaim semua dana yang sudah terkunci sebelum deadline. Kalau target belum penuh pun bisa diklaim sebagian — sisanya tetap bisa di-refund pembayar setelah deadline.'}</p>
      <div id="claim-area"></div>
    </div>
    <div class="panel">
      <h3>Transaksi tercatat di browser ini</h3>
      <p>Semua transaksi juga bisa diverifikasi publik di Horizon / stellar.expert.</p>
      <ul class="txlist" id="txlist"></ul>
    </div>
  </div>`;

  board.querySelector('#copy-link')!.addEventListener('click', async () => {
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    toast('Link patungan disalin.');
  });
  board.querySelector('#refresh')!.addEventListener('click', () => refreshStatus(true));
  renderTxs(id);
  renderClaimArea(pool, id, expired);
  await refreshStatus(false);
  refreshTimer = window.setInterval(() => {
    const cd = document.querySelector('#countdown');
    if (cd && currentPool) cd.textContent = countdownLabel(currentPool.deadline);
    refreshStatus(false);
  }, 30000);
}

function renderTxs(id: string) {
  const list = document.querySelector<HTMLUListElement>('#txlist');
  if (!list) return;
  const txs = loadTxs(id);
  list.innerHTML = txs.length
    ? txs.map((t) => `<li><span>${esc(t.label)}</span>
        <a class="hash" href="${explorerTxUrl(t.hash)}" target="_blank" rel="noreferrer">${t.hash.slice(0, 18)}…</a></li>`).join('')
    : '<li><span>Belum ada transaksi dari browser ini.</span></li>';
}

function renderClaimArea(pool: PoolConfig, id: string, expired: boolean) {
  const area = document.querySelector<HTMLDivElement>('#claim-area')!;
  const hasDemoSecret = Boolean(ls.get(orgSecretKey(id)));
  area.innerHTML = expired ? '' : `
    ${hasDemoSecret ? '' : `<label for="org-secret">Secret key organizer (testnet, hanya di memori)</label>
      <input id="org-secret" class="mono" type="password" placeholder="S…" autocomplete="off" />`}
    <button class="btn daun" id="claim-btn" style="margin-top:12px">Klaim dana terkunci</button>
    <span class="hint" id="claim-hint"></span>`;
  const btn = area.querySelector<HTMLButtonElement>('#claim-btn');
  btn?.addEventListener('click', async () => {
    btn.disabled = true;
    btn.innerHTML = '<span class="spin">◌</span> Mengklaim…';
    try {
      const secret = ls.get(orgSecretKey(id)) ?? area.querySelector<HTMLInputElement>('#org-secret')?.value.trim();
      if (!secret) throw new Error('Isi secret key organizer dulu');
      const kp = Keypair.fromSecret(secret);
      if (kp.publicKey() !== pool.organizer) throw new Error('Secret key tidak cocok dengan alamat organizer patungan ini');
      const locked = await fetchLockedBalances(pool);
      const hash = await claimAll(kp, locked.map((b) => b.id));
      recordTx(id, `Organizer klaim ${locked.length} bagian`, hash);
      toast('Dana berhasil diklaim organizer.');
      renderTxs(id);
      await refreshStatus(true);
    } catch (e) {
      toast(describeTxError(e), true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Klaim dana terkunci';
    }
  });
}

async function refreshStatus(manual: boolean) {
  const pool = currentPool;
  if (!pool) return;
  const id = poolId(pool);
  const expired = Date.now() / 1000 >= pool.deadline;
  let horizonOk = true;
  try {
    lockedCache = await fetchLockedBalances(pool);
  } catch {
    horizonOk = false;
    lockedCache = [];
    if (manual) toast('Horizon testnet tidak terjangkau, coba refresh lagi.', true);
  }
  const matched = matchParticipants(pool, lockedCache);
  const collected = lockedCache.reduce((s, b) => s + Number(b.amount), 0);
  const total = poolTotal(pool);
  const label = document.querySelector('#collected-label');
  const bar = document.querySelector<HTMLDivElement>('#progress-bar');
  if (label) label.textContent = horizonOk
    ? `Terkunci ${formatXlm(collected)} dari ${matched.size}/${pool.participants.length} peserta`
    : 'Status Horizon tidak terjangkau — peserta tetap ditampilkan, refresh untuk verifikasi';
  if (bar) bar.style.width = `${Math.min(100, (collected / total) * 100)}%`;

  const wrap = document.querySelector<HTMLDivElement>('#participants');
  if (!wrap) return;
  const shareUrl = `${location.origin}${location.pathname}#p=${encodePool(pool)}`;
  wrap.innerHTML = '';
  for (const p of pool.participants) {
    const balance = matched.get(p.name);
    const hasPayerKey = Boolean(ls.get(payerSecretKey(id, p.name)));
    const status = balance
      ? expired
        ? '<span class="status expired">terkunci · bisa refund</span>'
        : '<span class="status locked">terkunci di escrow</span>'
      : '<span class="status wait">belum bayar</span>';
    const row = el('div', 'participant');
    row.innerHTML = `
      <div><span class="p-name">${esc(p.name)}</span>${status}
        <div class="hint">${balance ? `escrow <span class="mono">${balance.id.slice(0, 14)}…</span> · pembayar <span class="mono">${balance.sponsor.slice(0, 6)}…${balance.sponsor.slice(-4)}</span>` : 'menunggu pembayaran'}</div>
      </div>
      <div class="p-amount">${formatXlm(p.amount)}</div>
      <div class="p-actions"></div>
      <div class="qr-box"></div>`;
    const actions = row.querySelector<HTMLDivElement>('.p-actions')!;
    const qrBox = row.querySelector<HTMLDivElement>('.qr-box')!;

    if (!balance && !expired) {
      const payBtn = el('button', 'btn kunyit small', hasPayerKey ? 'Bayar (akun demo)' : 'Bayar pakai akun demo');
      payBtn.addEventListener('click', () => payAsDemo(pool, id, p.name, p.amount, payBtn));
      actions.append(payBtn);
      const qrBtn = el('button', 'btn ghost small', 'QR bayar');
      qrBtn.addEventListener('click', async () => {
        if (qrBox.classList.contains('open')) { qrBox.classList.remove('open'); return; }
        const deepLink = `${shareUrl}&pay=${encodeURIComponent(p.name)}`;
        const img = await QRCode.toDataURL(deepLink, { width: 296, margin: 1 });
        qrBox.innerHTML = `<img alt="QR link patungan untuk ${esc(p.name)}" src="${img}" />
          <div class="qr-text"><b>${esc(p.name)}</b> scan untuk membuka patungan ini lalu bayar ${formatXlm(p.amount)} ke escrow.
          Wallet Stellar juga bisa memakai <a href="${esc(sep7PayUri(pool, p.amount))}">URI SEP-7</a> (dukungan wallet bervariasi).</div>`;
        qrBox.classList.add('open');
      });
      actions.append(qrBtn);
    }
    if (balance && expired) {
      const refundBtn = el('button', 'btn small', 'Refund bagian ini');
      refundBtn.addEventListener('click', () => refundAsDemo(pool, id, p.name, balance, refundBtn));
      actions.append(refundBtn);
    }
    wrap.append(row);
  }
}

async function payAsDemo(pool: PoolConfig, id: string, name: string, amount: string, btn: HTMLButtonElement) {
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">◌</span> Membayar…';
  try {
    let secret = ls.get(payerSecretKey(id, name));
    if (!secret) {
      const kp = newDemoKeypair();
      secret = kp.secret();
      ls.set(payerSecretKey(id, name), secret);
      toast(`Akun demo ${name} dibuat, minta dana Friendbot…`);
      await fundWithFriendbot(kp.publicKey());
    }
    const kp = Keypair.fromSecret(secret);
    const { hash } = await payShare(kp, pool, normalizeAmount(Number(amount)));
    recordTx(id, `${name} bayar ${formatXlm(amount)} ke escrow`, hash);
    toast(`${name} sudah bayar — dana terkunci di escrow.`);
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(describeTxError(e), true);
    btn.disabled = false;
    btn.textContent = 'Bayar pakai akun demo';
  }
}

async function refundAsDemo(pool: PoolConfig, id: string, name: string, balance: LockedBalance, btn: HTMLButtonElement) {
  btn.disabled = true;
  btn.innerHTML = '<span class="spin">◌</span> Refund…';
  try {
    const secret = ls.get(payerSecretKey(id, name));
    if (!secret) {
      throw new Error(`Kunci akun demo ${name} tidak ada di browser ini — refund harus dari akun pembayar aslinya (${balance.sponsor.slice(0, 6)}…).`);
    }
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== balance.sponsor) throw new Error('Akun demo di browser ini bukan pembayar bagian tersebut');
    const hash = await refundShare(kp, balance.id);
    recordTx(id, `${name} refund ${formatXlm(balance.amount)}`, hash);
    toast(`${name} berhasil menarik kembali bagiannya.`);
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(describeTxError(e), true);
    btn.disabled = false;
    btn.textContent = 'Refund bagian ini';
  }
}

renderCreate();
renderBoard();
window.addEventListener('hashchange', renderBoard);
