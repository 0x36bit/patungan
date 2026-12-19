# Patungan — group split bill with automatic refunds on Stellar

[![CI](https://github.com/0x36bit/patungan/actions/workflows/ci.yml/badge.svg)](https://github.com/0x36bit/patungan/actions/workflows/ci.yml)

**Live demo:** https://0x36bit.github.io/patungan/ · **Submission:** https://dorahacks.io/build/55428
**Fastest way to judge this:** open the demo and click **"▶ Run the ~60-second judge demo"** — one click
proves both paths live on Stellar testnet (details below). UI is English by default, Indonesian via the EN/ID toggle.

![Patungan pool board](screenshots/board-desktop.png)

| Proof | Number |
| --- | --- |
| Judge mode (1 click, both paths, live testnet) | 5 Friendbot accounts, 6 payment/claim/refund txs, 2 protocol rejections, 59 s |
| Demo video | 90 s, captions burned in + `.srt`: [`video/patungan-demo-90s.mp4`](video/patungan-demo-90s.mp4) |
| USDC settlement | Circle testnet USDC; demo pay = 1 atomic tx (trustline + DEX swap + escrow), proven live (`npm run usdc-proof`) |
| Real wallet | Freighter connect for pay/claim/refund, testnet-only guard (refuses mainnet) |
| Unit tests | 30/30 passing (`npm test`), CI on every push |
| E2E proof script | `npm run e2e` — same lib code the UI ships, live testnet |
| Backend / database / API keys | 0 / 0 / 0 — pool config lives in the URL, money state is read from Horizon |
| Custodian | none — the organizer never holds participants' funds |

**Patungan** is a group split-bill app for the way Indonesia actually shares costs —
makan bareng (group meals), kos (shared boarding-house bills), arisan, group trips and gifts.
The usual pain: the organizer fronts the money ("nalangin"), chases people in the WhatsApp
group, and if the plan falls through, someone's money is stuck with someone else.

Patungan removes the organizer from custody entirely, using a Stellar-native mechanism:

- Each participant locks their share in a **claimable balance** with two claimants:
  - the **organizer**, with predicate `before_absolute_time(deadline)` — can claim only *before* the deadline;
  - the **payer**, with predicate `not(before_absolute_time(deadline))` — can take their own money back only *after* it.
- Target met: the organizer claims everything in **one transaction** before the deadline.
  The app only unlocks Claim at full target (all-or-refund); honest note — the protocol itself
  would allow a partial claim, the app refuses to, and says so in the UI.
- Target missed: every payer refunds **themselves** after the deadline. No organizer approval,
  no server, no custodian — the Stellar protocol enforces both sides of the deadline, and
  early/late claims are rejected on-chain (`op_cannot_claim`, proven live below).

The pool itself lives in the share link (config encoded in the URL hash), and the public
status page reads locked balances straight from Horizon — anyone in the group can verify
who has paid without an account or login.

## Judge mode — the whole proof in one click (~60 s)

Click the button at the top of the demo. It runs **both paths concurrently** with throwaway
Friendbot accounts (secrets only in tab memory) and prints every tx hash with explorer links:

1. 5 accounts created + funded in parallel (organizer + 4 payers).
2. **Pool A "Group dinner"** (30 XLM, 3 × 10): Budi, Sari, Andi lock their shares → Budi's
   early refund attempt is **rejected by the protocol** → organizer claims all 30 XLM in 1 tx → escrow empty.
3. **Pool B "Trip cancelled"** (10 XLM, deadline ~48 s): Dedi locks his share → deadline passes →
   organizer's late claim is **rejected by the protocol** → Dedi refunds himself → escrow empty.

Verified live repeatedly on 2026-12-19 (latest run 59 s; reproduce with `npm run judge`):
payments `9d8df6bb…`, `e123611b…`, `6f340291…`, organizer claim
`7e071a3addcce4a8d23fcba0e7e576a31c2a310605b3d0b4575a89fb32d4618e`, Pool B payment `58772612…`,
payer refund `30d2220727af64c7531dacf8304c357b36dd8b9f4c2e408d6741ceb01a60d9b6` — all on
Stellar testnet, checkable on [stellar.expert](https://stellar.expert/explorer/testnet).

## USDC settlement (Circle testnet)

Pools can settle in **USDC** instead of XLM (asset picker in the create form; the
predicate mechanism is asset-agnostic). Issuer is Circle's Stellar **testnet** USDC
`GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`. The funding UX is the
hard part, so demo pay is **one atomic transaction**: add USDC trustline →
`pathPaymentStrictReceive` buys the exact USDC amount with testnet XLM on the Stellar
DEX (sendMax = live quote + 10%) → lock it in escrow. Organizer claim auto-prepends a
trustline if missing. Freighter pay instead spends the wallet's own USDC balance
(fund it at [faucet.circle.com](https://faucet.circle.com/), Stellar Testnet) — no
surprise swap. Proven live 2026-12-19 (`npm run usdc-proof`): pay
`edce893cb8a721cb284051449a003200bcf299cb7bc23de5a43b60c66709f2da` (2 USDC locked,
DEX quote 0.9003514 XLM), organizer claim
`7eab7bf42215b21b52c90575c64ea97cbb10e53acf0fb2996b2cba47230383ed`, escrow empty after.

## Run it (one command)

```bash
npm install && npm run dev
```

Then open the printed local URL. Everything runs against **Stellar testnet**
(Horizon testnet + Friendbot); no real funds, no API keys, no backend.

Manual flow (~2 minutes):

1. **Create a pool**: title, total, asset (XLM or USDC testnet), participant names, deadline.
   Leave the organizer address empty and the browser creates a Friendbot-funded demo
   organizer account (secret kept only in your browser's localStorage, testnet only).
2. Share the link (copy button / WhatsApp). The board on the right is the public status page.
3. Each participant clicks **Pay with demo account** — a throwaway Friendbot account is
   created in-browser and locks their share in escrow (USDC pools auto-swap, see above) —
   or **Pay with Freighter** to sign with a real testnet wallet. Or scan the per-participant **QR**
   to open the pool on a phone; a SEP-7 `web+stellar:tx` URI is also provided for
   Stellar wallets (wallet support for SEP-7 `replace` fields varies).
4. When the target is fully locked, **Claim locked funds** unlocks and the organizer claims
   all shares in one transaction before the deadline.
5. To see the refund path, create a pool with the **5 minutes** deadline chip, pay one share,
   wait for the deadline, and click **Refund this share** — the payer pulls their own money
   back, and the organizer can no longer claim it.

## Verify

```bash
npm test          # 30 unit tests: split math, URL config, predicates, SEP-7, matching,
                  # claim gate, memo cap, EN/ID parity, judge steps, pool-id fingerprint,
                  # USDC asset/filter, Freighter connect/sign (mocked extension API)
npm run judge     # live judge mode from terminal (~60 s)
npm run usdc-proof # live USDC trustline+swap+escrow+claim proof (~15 s)
npm run e2e       # longer live testnet proof using the exact lib code the UI ships (~2 min)
npm run build
```

### Earlier testnet proof (e2e, app lib code)

Run 2026-12-18 (Stellar testnet, organizer `GANGSJXRZ54ERJTALN74RDKQ63OZEETYSPA3KTSN6EXWLBFW7C6AL6XZ`):

- Pool A "Makan bareng" 40 XLM / 4 orang — 3 peserta bayar ke escrow:
  Budi `5e0830fcfc7194a7a7eebe0f9e04ceb6d652ec5ff79f6a81bd4c244c96969770`,
  Sari `2157d59af6bcbf86fff102c66443dd159bdeea92de8be168741e6cde3bf99f0a`,
  Andi `7cb6205c9c9462a51722f6ffa5341d13c8194dec59803e7834f3603461aa0808`.
  Refund sebelum deadline ditolak protokol; organizer klaim 30 XLM dalam satu tx:
  `195ae34c5d5aac104a54d825c3ee794b1f7a7c314adf92651bc9e3a4cca147b9`. Escrow kosong setelah klaim.
- Pool B "Trip batal" — Dedi bayar `d3f8263f4168fed67beea0697a6f357d447ef56ea291ccfe0614b2913004ab20`,
  deadline lewat, klaim organizer ditolak protokol, Dedi refund sendiri:
  `b059aa16a3e55904748aed2af285da2cb48026aa411e0d6cb1b1920404ce5458`. Escrow kosong setelah refund.

Earlier mechanism spike (same predicates, standalone script): organizer claim
`77626986da69c3f7606e626be3282e14199ddf8bbc6fe651266089d41e94fa85`, payer refund
`03f7681109741f9fb6dd96032665fcdbe690ebd7ffa82a82e48dccc4c5a8acef` — both on Stellar
testnet, verifiable on [stellar.expert](https://stellar.expert/explorer/testnet).

## How it works

| Piece | Implementation |
| --- | --- |
| Pool config | JSON → base64url in the URL hash (`src/lib/pool.ts`). No database. |
| Escrow | `createClaimableBalance` (XLM or Circle testnet USDC) with organizer-before / payer-not-before deadline predicates (`src/lib/stellar.ts`). |
| Public status | Horizon `GET /claimable_balances?claimant=<organizer>` (paginated), filtered by asset + exact deadline predicates, matched to participants by amount. Each pool fingerprints its deadline second + payment memo (`ptg:<pid>:pay`) so pools from one organizer cannot cross-match. |
| Judge mode | `src/lib/judge.ts` — both paths concurrently, expected protocol rejections asserted as `op_cannot_claim` specifically. |
| Claim gate | Claim button + submit path re-check full funding against live Horizon state (`isFullyFunded`, stroop precision). |
| Pay | In-browser demo account (Friendbot, USDC auto-swap) for judges; Freighter sign (`src/lib/freighter.ts`, lazy-loaded, testnet-only guard); per-participant QR deep link + SEP-7 tx URI. |
| Claim / refund | `claimClaimableBalance` — organizer claims all locked balances in one tx; payer refunds their own after deadline. |
| UI | Vite + TypeScript, no framework. Receipt-style board ("nota warung"), EN default + ID toggle (`src/lib/i18n.ts`, parity-tested). |

## Honest limits (MVP)

- **Testnet only** (XLM + Circle testnet USDC). Mainnet is deliberately not wired up;
  the Freighter guard refuses to sign anything but testnet. USDC demo-pay depends on
  testnet DEX liquidity for the auto-swap (sendMax capped at quote + 10%).
- **Partial claim:** the protocol allows the organizer to claim whatever is locked before the
  deadline. The app gates Claim to full target only (all-or-refund) and discloses this in the
  UI — but a determined organizer using another client could still claim partially. A strict
  all-or-nothing guarantee would need a contract; we don't claim otherwise.
- **Demo accounts are throwaway.** Secrets for demo organizer/payers live in the browser's
  localStorage so judges can run the whole flow without a wallet. Never paste a secret key
  that holds real funds — the app says so in the UI.
- **Matching is by asset + fingerprinted deadline + amount.** Pools created in the app
  carry a random pool id in the deadline's second component and payment memo; a
  hand-crafted pool with identical organizer/deadline/amounts could still cross-match.
- **SEP-7 wallet support varies.** The QR deep link always works; the SEP-7 tx URI relies
  on wallet support for `replace` fields. Freighter flow is unit-tested against a mocked
  extension API; verify once with the installed extension before relying on it live.
- No notifications, accounts, or fiat on/off-ramp — deliberately out of scope for the MVP.

## Disclosure

Built during Stellar Hacks: Full Orbit (Dec 2026) with AI assistance (Muse) for code,
tests and copy, directed and reviewed by the author (0x36bit). All on-chain behavior above
was verified live on Stellar testnet; transaction hashes are listed so judges can check
independently rather than trust this README.

## License

MIT
