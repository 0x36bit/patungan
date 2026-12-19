import './style.css';
import QRCode from 'qrcode';
import { Keypair } from '@stellar/stellar-sdk';
import {
  applyPoolFingerprint, countdownLabel, decodePool, encodePool, formatAmount,
  formatDeadline, isFullyFunded, newPoolPid, normalizeAmount, poolAssetCode,
  poolId, poolMemo, poolTotal, splitEqual, validatePool,
  type PoolAsset, type PoolConfig,
} from './lib/pool.ts';
import {
  buildUnsignedTx, claimAll, claimOps, describeTxError, explorerAccountUrl,
  explorerTxUrl, fetchLockedBalances, fundWithFriendbot, matchParticipants,
  newDemoKeypair, payOps, payShare, refundOps, refundShare, sep7PayUri,
  submitSignedTx, type LockedBalance,
} from './lib/stellar.ts';
import { connectFreighter, FreighterError, signWithFreighter } from './lib/freighter.ts';
import { t, type Lang } from './lib/i18n.ts';
import { JUDGE_STEPS, runJudgeDemo, type JudgeEvent, type JudgeStep } from './lib/judge.ts';

// ---------- language: English default (judges), Indonesian one tap away ----------
const ls = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};
let lang: Lang = ls.get('patungan:lang') === 'id' ? 'id' : 'en';
const T = (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(lang, key, vars);
const fmt = (pool: PoolConfig, amount: string | number) => formatAmount(amount, poolAssetCode(pool), lang);

/** Bilingual message for any thrown error (Freighter codes, USDC funding, protocol). */
function errText(e: unknown): string {
  if (e instanceof FreighterError) {
    if (e.code === 'FREIGHTER_NOT_INSTALLED') return T('freighterNotInstalled');
    if (e.code === 'FREIGHTER_WRONG_NETWORK') return T('freighterWrongNetwork');
    return T('freighterRejected');
  }
  if (e instanceof Error && e.message.startsWith('USDC_INSUFFICIENT')) return T('usdcInsufficient');
  return describeTxError(e, lang);
}

// ---------- Freighter state (public key only; signing stays in the extension) ----------
let freighterAddress: string | null = null;
async function ensureFreighter(): Promise<string> {
  if (!freighterAddress) freighterAddress = await connectFreighter();
  return freighterAddress;
}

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

// ---------- judge mode state (survives language toggle re-render) ----------
interface JudgeStepState { state: 'idle' | 'run' | 'ok' | 'fail'; hashes: string[]; note?: string }
const judgeState = new Map<JudgeStep, JudgeStepState>(
  JUDGE_STEPS.map((s) => [s, { state: 'idle', hashes: [] }]),
);
let judgeRunning = false;
let judgeStatus = '';

function renderJudgeSteps() {
  const list = document.querySelector<HTMLOListElement>('#judge-steps');
  if (!list) return;
  const anyStarted = [...judgeState.values()].some((s) => s.state !== 'idle');
  list.style.display = anyStarted ? '' : 'none';
  list.innerHTML = JUDGE_STEPS.map((step) => {
    const s = judgeState.get(step)!;
    const icon = s.state === 'ok' ? '✓' : s.state === 'run' ? '◌' : s.state === 'fail' ? '✕' : '○';
    const hashes = s.hashes.map((h) =>
      ` <a class="hash" href="${explorerTxUrl(h)}" target="_blank" rel="noreferrer">${h.slice(0, 12)}…</a>`).join('');
    const note = s.note === 'rejected' ? ` <b>${esc(T('jRejectedOk'))}</b>` : '';
    return `<li class="jstep ${s.state}"><span class="jicon">${icon}</span><span>${esc(T(step))}${note}${hashes}</span></li>`;
  }).join('');
  const status = document.querySelector('#judge-status');
  if (status) status.textContent = judgeStatus;
  const btn = document.querySelector<HTMLButtonElement>('#judge-btn');
  if (btn) {
    btn.disabled = judgeRunning;
    btn.textContent = judgeRunning ? T('judgeRunning') : T('judgeBtn');
  }
}

async function startJudgeDemo() {
  if (judgeRunning) return;
  judgeRunning = true;
  judgeStatus = '';
  for (const s of JUDGE_STEPS) judgeState.set(s, { state: 'idle', hashes: [] });
  renderJudgeSteps();
  const started = Date.now();
  const ticker = window.setInterval(() => {
    if (judgeRunning) {
      judgeStatus = `${T('judgeRunning')} ${Math.round((Date.now() - started) / 1000)}s`;
      const status = document.querySelector('#judge-status');
      if (status) status.textContent = judgeStatus;
    }
  }, 1000);
  try {
    const result = await runJudgeDemo((e: JudgeEvent) => {
      judgeState.set(e.step, {
        state: e.state, hashes: e.hashes ?? judgeState.get(e.step)?.hashes ?? [], note: e.note,
      });
      renderJudgeSteps();
    });
    judgeStatus = T('judgeDone', { s: Math.round(result.elapsedMs / 1000) });
  } catch (e) {
    for (const [step, s] of judgeState) {
      if (s.state === 'run') judgeState.set(step, { ...s, state: 'fail' });
    }
    judgeStatus = T('judgeFailed', { msg: errText(e) });
  } finally {
    window.clearInterval(ticker);
    judgeRunning = false;
    renderJudgeSteps();
  }
}

// ---------- page skeleton ----------
function renderApp() {
  document.documentElement.lang = lang;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.innerHTML = `
<header class="top">
  <div class="coin" aria-hidden="true">P</div>
  <div class="brand">Patungan<small>${esc(T('brandSub'))}</small></div>
  <div class="lang-toggle" role="group" aria-label="Language / Bahasa">
    <button type="button" data-lang="en" class="${lang === 'en' ? 'active' : ''}">EN</button>
    <button type="button" data-lang="id" class="${lang === 'id' ? 'active' : ''}">ID</button>
  </div>
  <button type="button" class="chip" id="freighter-btn">${esc(freighterAddress
    ? T('freighterConnected', { addr: `${freighterAddress.slice(0, 6)}…${freighterAddress.slice(-4)}` })
    : T('freighterConnect'))}</button>
  <div class="badge-testnet">${esc(T('testnetBadge'))}</div>
</header>
<section class="hero">
  <h1>${esc(T('heroTitleA'))} <span class="hl">${esc(T('heroTitleHl'))}</span></h1>
  <p>${T('heroBody')}</p>
</section>
<section class="judge" aria-label="Judge mode">
  <div class="judge-text">
    <h2>${esc(T('judgeTitle'))}</h2>
    <p>${esc(T('judgeBody'))}</p>
    <p class="hint">${esc(T('judgeNote'))}</p>
  </div>
  <div class="judge-action">
    <button class="btn primary judge-btn" id="judge-btn">${esc(T('judgeBtn'))}</button>
    <div class="judge-status" id="judge-status" role="status"></div>
  </div>
  <ol class="judge-steps" id="judge-steps" style="display:none" aria-live="polite"></ol>
</section>
<section class="steps" aria-label="How it works">
  <div class="step"><span class="no">01</span><b>${esc(T('step1t'))}</b><span>${esc(T('step1b'))}</span></div>
  <div class="step"><span class="no">02</span><b>${esc(T('step2t'))}</b><span>${esc(T('step2b'))}</span></div>
  <div class="step"><span class="no">03</span><b>${esc(T('step3t'))}</b><span>${esc(T('step3b'))}</span></div>
</section>
<main class="grid">
  <section class="card" id="create-card" aria-label="${esc(T('createTitle'))}"></section>
  <section id="board" aria-label="Pool status"></section>
</main>
<footer>${T('footer')}</footer>`;

  app.querySelectorAll<HTMLButtonElement>('.lang-toggle button').forEach((btn) => {
    btn.addEventListener('click', () => {
      lang = btn.dataset.lang as Lang;
      ls.set('patungan:lang', lang);
      renderApp();
    });
  });
  app.querySelector<HTMLButtonElement>('#judge-btn')!.addEventListener('click', startJudgeDemo);
  app.querySelector<HTMLButtonElement>('#freighter-btn')!.addEventListener('click', async () => {
    try { await ensureFreighter(); renderApp(); }
    catch (e) { toast(errText(e), true); }
  });
  renderJudgeSteps();
  renderCreate();
  void renderBoard();
}

// ---------- create form ----------
function renderCreate() {
  const card = document.querySelector<HTMLElement>('#create-card')!;
  const defaultDeadline = new Date(Date.now() + 60 * 60 * 1000);
  defaultDeadline.setSeconds(0, 0);
  const localValue = new Date(defaultDeadline.getTime() - defaultDeadline.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 16);
  card.innerHTML = `
    <h2>${esc(T('createTitle'))}</h2>
    <p class="sub">${esc(T('createSub'))}</p>
    <label for="f-title">${esc(T('fTitle'))}</label>
    <input id="f-title" value="Makan bareng" maxlength="60" />
    <div class="row2">
      <div>
        <label for="f-total">${esc(T('fTotal'))}</label>
        <input id="f-total" type="number" min="0.1" step="0.1" value="40" />
      </div>
      <div>
        <label for="f-deadline">${esc(T('fDeadline'))}</label>
        <input id="f-deadline" type="datetime-local" value="${localValue}" />
      </div>
    </div>
    <label for="f-asset">${esc(T('fAsset'))}</label>
    <select id="f-asset">
      <option value="XLM">${esc(T('assetXlm'))}</option>
      <option value="USDC">${esc(T('assetUsdc'))}</option>
    </select>
    <div class="hint">${esc(T('assetHint'))}</div>
    <div class="chips" role="group" aria-label="Quick deadline">
      <button type="button" class="chip" data-mins="5">${esc(T('chip5'))}</button>
      <button type="button" class="chip" data-mins="60">${esc(T('chip60'))}</button>
      <button type="button" class="chip" data-mins="1440">${esc(T('chipTomorrow'))}</button>
    </div>
    <label for="f-names">${esc(T('fNames'))}</label>
    <textarea id="f-names">Budi
Sari
Andi
Rina</textarea>
    <div class="hint" id="split-hint"></div>
    <label for="f-organizer">${esc(T('fOrganizer'))}</label>
    <input id="f-organizer" class="mono" placeholder="${esc(T('organizerPh'))}" autocomplete="off" />
    <div class="hint">${esc(T('organizerHint'))}</div>
    <button class="btn primary" id="f-create">${esc(T('createBtn'))}</button>`;

  const hint = card.querySelector<HTMLDivElement>('#split-hint')!;
  const updateHint = () => {
    const total = Number(card.querySelector<HTMLInputElement>('#f-total')!.value);
    const names = card.querySelector<HTMLTextAreaElement>('#f-names')!.value.split('\n').filter((s) => s.trim());
    hint.textContent = names.length && total > 0
      ? T('splitHint', { n: names.length, amount: formatAmount(total / names.length, (card.querySelector<HTMLSelectElement>('#f-asset')?.value as PoolAsset) ?? 'XLM', lang) })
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
    btn.innerHTML = `<span class="spin">◌</span> ${esc(T('creating'))}`;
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
      const asset = card.querySelector<HTMLSelectElement>('#f-asset')!.value as PoolAsset;
      const pool: PoolConfig = applyPoolFingerprint({
        v: 1, title, organizer, deadline, asset, pid: newPoolPid(),
        participants: splitEqual(total, names),
      });
      const errors = validatePool(pool);
      if (errors.length) throw new Error(errors.join('; '));
      if (demoSecret) ls.set(orgSecretKey(poolId(pool)), demoSecret);
      location.hash = `p=${encodePool(pool)}`;
      toast(T('createdToast'));
      document.querySelector('#board')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      toast(errText(e), true);
    } finally {
      btn.disabled = false;
      btn.textContent = T('createBtn');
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
  const board = document.querySelector<HTMLElement>('#board');
  if (!board) return;
  const pool = poolFromHash();
  currentPool = pool;
  window.clearInterval(refreshTimer);
  if (!pool) {
    board.innerHTML = `<div class="empty"><b>${esc(T('boardEmptyT'))}</b>${esc(T('boardEmptyB'))}</div>`;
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
      · ${esc(T('deadlineWord'))} ${formatDeadline(pool.deadline, lang)} (<span id="countdown">${countdownLabel(pool.deadline, Date.now(), lang)}</span>)</div>
    </div>
    <div class="dash"></div>
    <div class="progress-wrap">
      <div class="progress-label"><span id="collected-label">${esc(T('loadingHorizon'))}</span><span>${esc(T('targetWord'))} ${fmt(pool, poolTotal(pool))}</span></div>
      <div class="progress" role="progressbar" aria-label="Locked funds"><div id="progress-bar"></div></div>
    </div>
    <div id="participants"></div>
    <div class="total-row"><span>${esc(T('totalPool'))}</span><span class="mono">${fmt(pool, poolTotal(pool))}</span></div>
    ${poolAssetCode(pool) === 'USDC' ? `<div class="hint">${esc(T('usdcBoardNote'))}</div>` : ''}
    ${pool.pid ? `<div class="hint mono">${esc(T('poolIdNote', { pid: pool.pid }))}</div>` : ''}
    <div class="share-row">
      <input readonly value="${esc(shareUrl)}" aria-label="Pool link" id="share-url" />
      <button class="btn ghost small" id="copy-link">${esc(T('copyLink'))}</button>
      <a class="btn ghost small" style="text-decoration:none" target="_blank" rel="noreferrer"
         href="https://wa.me/?text=${encodeURIComponent(T('whatsappText', { title: pool.title, url: shareUrl }))}">${esc(T('sendWhatsapp'))}</a>
      <button class="btn ghost small" id="refresh">${esc(T('refresh'))}</button>
    </div>
    <div class="panel" id="organizer-panel">
      <h3>${esc(T('orgPanelT'))}</h3>
      <p>${esc(expired ? T('orgExpired') : T('orgBefore'))}</p>
      <div id="claim-area"></div>
    </div>
    <div class="panel">
      <h3>${esc(T('txPanelT'))}</h3>
      <p>${esc(T('txPanelB'))}</p>
      <ul class="txlist" id="txlist"></ul>
    </div>
  </div>`;

  board.querySelector('#copy-link')!.addEventListener('click', async () => {
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    toast(T('copiedToast'));
  });
  board.querySelector('#refresh')!.addEventListener('click', () => refreshStatus(true));
  renderTxs(id);
  renderClaimArea(pool, id, expired);
  await refreshStatus(false);
  refreshTimer = window.setInterval(() => {
    const cd = document.querySelector('#countdown');
    if (cd && currentPool) cd.textContent = countdownLabel(currentPool.deadline, Date.now(), lang);
    void refreshStatus(false);
  }, 30000);
}

function renderTxs(id: string) {
  const list = document.querySelector<HTMLUListElement>('#txlist');
  if (!list) return;
  const txs = loadTxs(id);
  list.innerHTML = txs.length
    ? txs.map((tx) => `<li><span>${esc(tx.label)}</span>
        <a class="hash" href="${explorerTxUrl(tx.hash)}" target="_blank" rel="noreferrer">${tx.hash.slice(0, 18)}…</a></li>`).join('')
    : `<li><span>${esc(T('noTx'))}</span></li>`;
}

function renderClaimArea(pool: PoolConfig, id: string, expired: boolean) {
  const area = document.querySelector<HTMLDivElement>('#claim-area');
  if (!area) return;
  const hasDemoSecret = Boolean(ls.get(orgSecretKey(id)));
  area.innerHTML = expired ? '' : `
    ${hasDemoSecret ? '' : `<label for="org-secret">${esc(T('secretLabel'))}</label>
      <input id="org-secret" class="mono" type="password" placeholder="S…" autocomplete="off" />`}
    <button class="btn daun" id="claim-btn" style="margin-top:12px" disabled>${esc(T('claimBtn'))}</button>
    <button class="btn ghost" id="claim-freighter-btn" style="margin-top:12px" disabled>${esc(T('freighterClaim'))}</button>
    <div class="hint" id="claim-hint"></div>`;
  area.querySelector<HTMLButtonElement>('#claim-freighter-btn')
    ?.addEventListener('click', (ev) => void claimWithFreighter(pool, id, ev.currentTarget as HTMLButtonElement));
  const btn = area.querySelector<HTMLButtonElement>('#claim-btn');
  btn?.addEventListener('click', async () => {
    btn.disabled = true;
    btn.innerHTML = `<span class="spin">◌</span> ${esc(T('claiming'))}`;
    try {
      const secret = ls.get(orgSecretKey(id)) ?? area.querySelector<HTMLInputElement>('#org-secret')?.value.trim();
      if (!secret) throw new Error(T('secretMissing'));
      const kp = Keypair.fromSecret(secret);
      if (kp.publicKey() !== pool.organizer) throw new Error(T('secretMismatch'));
      const locked = await fetchLockedBalances(pool);
      // All-or-refund gate: re-check against live Horizon state, not the cache.
      if (!isFullyFunded(pool, locked.map((b) => b.amount))) {
        throw new Error(T('claimLockedHint', {
          collected: fmt(pool, locked.reduce((s, b) => s + Number(b.amount), 0)),
          total: fmt(pool, poolTotal(pool)),
        }));
      }
      const hash = await claimAll(kp, locked.map((b) => b.id), pool);
      recordTx(id, T('claimRecord', { n: locked.length }), hash);
      toast(T('claimSuccess'));
      renderTxs(id);
      await refreshStatus(true);
    } catch (e) {
      toast(errText(e), true);
    } finally {
      btn.textContent = T('claimBtn');
      void refreshStatus(false);
    }
  });
}

/** Enable Claim only at full target — the app-level all-or-refund gate. */
function updateClaimGate(pool: PoolConfig) {
  const btn = document.querySelector<HTMLButtonElement>('#claim-btn');
  const hint = document.querySelector<HTMLDivElement>('#claim-hint');
  if (!btn || !hint) return;
  const collected = lockedCache.reduce((s, b) => s + Number(b.amount), 0);
  const full = isFullyFunded(pool, lockedCache.map((b) => b.amount));
  btn.disabled = !full;
  const fBtn = document.querySelector<HTMLButtonElement>('#claim-freighter-btn');
  if (fBtn) fBtn.disabled = !full;
  hint.textContent = full
    ? T('claimReadyHint')
    : T('claimLockedHint', {
        collected: fmt(pool, collected),
        total: fmt(pool, poolTotal(pool)),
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
    if (manual) toast(T('horizonToast'), true);
  }
  const matched = matchParticipants(pool, lockedCache);
  const collected = lockedCache.reduce((s, b) => s + Number(b.amount), 0);
  const total = poolTotal(pool);
  const label = document.querySelector('#collected-label');
  const bar = document.querySelector<HTMLDivElement>('#progress-bar');
  if (label) label.textContent = horizonOk
    ? T('lockedLabel', {
        collected: fmt(pool, collected),
        n: matched.size, total: pool.participants.length,
      })
    : T('horizonDown');
  if (bar) bar.style.width = `${Math.min(100, (collected / total) * 100)}%`;
  updateClaimGate(pool);

  const wrap = document.querySelector<HTMLDivElement>('#participants');
  if (!wrap) return;
  const shareUrl = `${location.origin}${location.pathname}#p=${encodePool(pool)}`;
  wrap.innerHTML = '';
  for (const p of pool.participants) {
    const balance = matched.get(p.name);
    const hasPayerKey = Boolean(ls.get(payerSecretKey(id, p.name)));
    const status = balance
      ? expired
        ? `<span class="status expired">${esc(T('statusRefundable'))}</span>`
        : `<span class="status locked">${esc(T('statusLocked'))}</span>`
      : `<span class="status wait">${esc(T('statusWait'))}</span>`;
    const row = el('div', 'participant');
    row.innerHTML = `
      <div><span class="p-name">${esc(p.name)}</span>${status}
        <div class="hint">${balance
          ? esc(T('escrowInfo', {
              id: balance.id.slice(0, 14),
              payer: `${balance.sponsor.slice(0, 6)}…${balance.sponsor.slice(-4)}`,
            }))
          : esc(T('waitingPay'))}</div>
      </div>
      <div class="p-amount">${fmt(pool, p.amount)}</div>
      <div class="p-actions"></div>
      <div class="qr-box"></div>`;
    const actions = row.querySelector<HTMLDivElement>('.p-actions')!;
    const qrBox = row.querySelector<HTMLDivElement>('.qr-box')!;

    if (!balance && !expired) {
      const payBtn = el('button', 'btn kunyit small', hasPayerKey ? T('payDemoAgain') : T('payDemo'));
      payBtn.addEventListener('click', () => payAsDemo(pool, id, p.name, p.amount, payBtn));
      actions.append(payBtn);
      const qrBtn = el('button', 'btn ghost small', T('qrPay'));
      qrBtn.addEventListener('click', async () => {
        if (qrBox.classList.contains('open')) { qrBox.classList.remove('open'); return; }
        const deepLink = `${shareUrl}&pay=${encodeURIComponent(p.name)}`;
        const img = await QRCode.toDataURL(deepLink, { width: 296, margin: 1 });
        qrBox.innerHTML = `<img alt="QR ${esc(p.name)}" src="${img}" />
          <div class="qr-text"><b>${esc(p.name)}</b> ${esc(T('qrText', { amount: fmt(pool, p.amount) }))}
          <a href="${esc(sep7PayUri(pool, p.amount))}">${esc(T('qrSep7'))}</a> ${esc(T('qrVaries'))}</div>`;
        qrBox.classList.add('open');
      });
      actions.append(qrBtn);
      const fPayBtn = el('button', 'btn ghost small', T('freighterPay'));
      fPayBtn.addEventListener('click', () => void payWithFreighter(pool, id, p.name, p.amount, fPayBtn));
      actions.append(fPayBtn);
    }
    if (balance && expired) {
      const refundBtn = el('button', 'btn small', T('refundBtn'));
      refundBtn.addEventListener('click', () => refundAsDemo(pool, id, p.name, balance, refundBtn));
      actions.append(refundBtn);
      const fRefundBtn = el('button', 'btn ghost small', T('freighterRefund'));
      fRefundBtn.addEventListener('click', () => void refundWithFreighter(pool, id, p.name, balance, fRefundBtn));
      actions.append(fRefundBtn);
    }
    wrap.append(row);
  }
}

async function payAsDemo(pool: PoolConfig, id: string, name: string, amount: string, btn: HTMLButtonElement) {
  btn.disabled = true;
  btn.innerHTML = `<span class="spin">◌</span> ${esc(T('paying'))}`;
  try {
    let secret = ls.get(payerSecretKey(id, name));
    if (!secret) {
      const kp = newDemoKeypair();
      secret = kp.secret();
      ls.set(payerSecretKey(id, name), secret);
      toast(T('demoCreated', { name }));
      await fundWithFriendbot(kp.publicKey());
    }
    const kp = Keypair.fromSecret(secret);
    const { hash } = await payShare(kp, pool, normalizeAmount(Number(amount)), { autoSwap: true });
    recordTx(id, T('payRecord', { name, amount: fmt(pool, amount) }), hash);
    toast(T('paidToast', { name }));
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(errText(e), true);
    btn.disabled = false;
    btn.textContent = T('payDemo');
  }
}

async function refundAsDemo(pool: PoolConfig, id: string, name: string, balance: LockedBalance, btn: HTMLButtonElement) {
  btn.disabled = true;
  btn.innerHTML = `<span class="spin">◌</span> ${esc(T('refunding'))}`;
  try {
    const secret = ls.get(payerSecretKey(id, name));
    if (!secret) {
      throw new Error(T('refundKeyMissing', { name, payer: balance.sponsor.slice(0, 6) }));
    }
    const kp = Keypair.fromSecret(secret);
    if (kp.publicKey() !== balance.sponsor) throw new Error(T('refundWrong'));
    const hash = await refundShare(kp, balance.id);
    recordTx(id, T('refundRecord', { name, amount: fmt(pool, balance.amount) }), hash);
    toast(T('refundToast', { name }));
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(errText(e), true);
    btn.disabled = false;
    btn.textContent = T('refundBtn');
  }
}

// ---------- Freighter actions: build unsigned -> extension signs -> submit ----------
async function freighterSubmit(
  ops: Awaited<ReturnType<typeof payOps>>,
  memo: string,
): Promise<{ hash: string; address: string }> {
  const address = await ensureFreighter();
  const unsigned = await buildUnsignedTx(address, ops, memo);
  const signed = await signWithFreighter(unsigned, address);
  return { hash: await submitSignedTx(signed), address };
}

async function payWithFreighter(pool: PoolConfig, id: string, name: string, amount: string, btn: HTMLButtonElement) {
  btn.disabled = true;
  try {
    const address = await ensureFreighter();
    // Real wallet: pay from its own balance (no surprise DEX swap).
    const ops = await payOps(address, pool, normalizeAmount(Number(amount)), { autoSwap: false });
    const { hash } = await freighterSubmit(ops, poolMemo(pool));
    recordTx(id, T('payRecord', { name, amount: fmt(pool, amount) }), hash);
    toast(T('paidToast', { name }));
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(errText(e), true);
    btn.disabled = false;
  }
}

async function claimWithFreighter(pool: PoolConfig, id: string, btn: HTMLButtonElement) {
  btn.disabled = true;
  try {
    const address = await ensureFreighter();
    if (address !== pool.organizer) throw new Error(T('secretMismatch'));
    const locked = await fetchLockedBalances(pool);
    if (!isFullyFunded(pool, locked.map((b) => b.amount))) {
      throw new Error(T('claimLockedHint', {
        collected: fmt(pool, locked.reduce((sum, b) => sum + Number(b.amount), 0)),
        total: fmt(pool, poolTotal(pool)),
      }));
    }
    const ops = await claimOps(address, locked.map((b) => b.id), pool);
    const { hash } = await freighterSubmit(ops, poolMemo(pool, 'claim'));
    recordTx(id, T('claimRecord', { n: locked.length }), hash);
    toast(T('claimSuccess'));
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(errText(e), true);
  } finally {
    void refreshStatus(false);
  }
}

async function refundWithFreighter(pool: PoolConfig, id: string, name: string, balance: LockedBalance, btn: HTMLButtonElement) {
  btn.disabled = true;
  try {
    const address = await ensureFreighter();
    if (address !== balance.sponsor) throw new Error(T('refundWrong'));
    const { hash } = await freighterSubmit(refundOps(balance.id), poolMemo(pool, 'refund'));
    recordTx(id, T('refundRecord', { name, amount: fmt(pool, balance.amount) }), hash);
    toast(T('refundToast', { name }));
    renderTxs(id);
    await refreshStatus(true);
  } catch (e) {
    toast(errText(e), true);
    btn.disabled = false;
  }
}

renderApp();
window.addEventListener('hashchange', () => void renderBoard());
