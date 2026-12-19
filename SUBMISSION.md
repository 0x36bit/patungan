# DoraHacks submission — Stellar Hacks: Full Orbit (copy siap tempel)

Status: SUDAH submit — https://dorahacks.io/build/55428 (under review).
Repo publik: https://github.com/0x36bit/patungan · Demo live: https://0x36bit.github.io/patungan/
Deadline edit: 30 Des 2026 03.00 WIB. Akun DoraHacks: x36bit.
Winners perlu Didit KYC + dokumen pajak dalam 14 hari (bagian Jon).
Di bawah ini copy terbaru setelah iterasi champion 19 Des — tempel ke submission saat sesi Jon.

## Project name
Patungan — group split-bill with automatic refunds on Stellar

## Tagline
Split the bill without anyone fronting the money: shares lock in Stellar
claimable balances, the organizer claims before the deadline, and every payer
can refund themselves after it. No server, no custodian — the protocol
enforces the deadline.

## Description
Patungan is a group split-bill app for how Indonesia actually shares costs:
group meals (makan bareng), boarding-house bills (kos), arisan, group trips
and gifts. The usual pain: the organizer fronts the money ("nalangin"),
chases people in the WhatsApp group, and if the plan falls through, someone's
money is stuck with someone else.

Patungan removes the organizer from custody entirely, using a Stellar-native
mechanism. Each participant locks their share in a claimable balance with two
claimants: the organizer, with predicate `before_absolute_time(deadline)`, and
the payer, with predicate `not(before_absolute_time(deadline))`. Target met,
the organizer claims everything in one transaction before the deadline (the
app only unlocks Claim at full target — all-or-refund). Target missed, every
payer refunds themselves after the deadline. The Stellar protocol enforces
both sides; early/late claims are rejected on-chain (`op_cannot_claim`).

**Judge mode:** one click on the demo runs both paths live on testnet in ~60
seconds — 3 participants lock 10 XLM each, an early refund is rejected, the
organizer claims 30 XLM in 1 tx, while a second pool misses its deadline, the
late organizer claim is rejected, and the payer refunds themselves. Every tx
hash is printed with an explorer link. No wallet or signup needed.

Pools settle in **XLM or Circle testnet USDC**. USDC demo pay is one atomic
transaction — trustline, DEX swap of testnet XLM into the exact USDC amount,
escrow lock — so stablecoin pools work with zero funding setup; Freighter
users pay/claim/refund signed in the extension (testnet-only guard, refuses
mainnet). Each pool carries a pool-id fingerprint (deadline second + payment
memo) so pools from one organizer never cross-match on the status page.

The pool lives in the share link (config encoded in the URL hash), and the
public status page reads locked balances straight from Horizon, so anyone in
the group can verify who has paid without an account or login. Participants
pay with an in-browser Friendbot demo account, a per-participant QR code, or
a SEP-7 `web+stellar:tx` URI for Stellar wallets. UI in English with an
Indonesian toggle (the market's language).

## What's built / proof (quantified)
- Judge mode verified live 2026-12-19 (59 s): 5 Friendbot accounts, 6
  successful txs, 2 protocol rejections (`op_cannot_claim`), both escrows
  empty at the end. Organizer claim tx
  `7e071a3addcce4a8d23fcba0e7e576a31c2a310605b3d0b4575a89fb32d4618e`,
  payer refund tx
  `30d2220727af64c7531dacf8304c357b36dd8b9f4c2e408d6741ceb01a60d9b6`
  (Stellar testnet, verifiable on stellar.expert; full hash list in README).
- USDC proof live 2026-12-19 (`npm run usdc-proof`): pay
  `edce893cb8a721cb284051449a003200bcf299cb7bc23de5a43b60c66709f2da`
  (trustline + swap + 2 USDC escrow in 1 tx), claim
  `7eab7bf42215b21b52c90575c64ea97cbb10e53acf0fb2996b2cba47230383ed`.
- 90-second demo video with burned-in captions in the repo:
  `video/patungan-demo-90s.mp4`.
- Earlier e2e run (2026-12-18) with the same lib code the UI ships:
  `npm run e2e` reproduces it; hashes in README.
- 30/30 unit tests (`npm test`): split math, URL config, claimable-balance
  predicates, SEP-7 URI (XLM + USDC), participant matching, all-or-refund
  claim gate, memo byte cap, EN/ID copy parity, pool-id fingerprint, Horizon
  record filter, Freighter connect/sign against a mocked extension API.
  CI (GitHub Actions) runs tests + build on every push.
- 0 backend, 0 database, 0 API keys. Receipt-style ("nota warung") board,
  mobile responsive, EN/ID toggle.
- Honest MVP limits in README: testnet only (XLM + Circle testnet USDC),
  demo accounts are throwaway, SEP-7 wallet support varies, USDC demo-pay
  needs testnet DEX liquidity, protocol would allow partial claim so the app
  gates it and discloses that.

## Links
- Repo: https://github.com/0x36bit/patungan
- Demo: https://0x36bit.github.io/patungan/ (click "Run the ~60-second judge demo")
- Video demo: `video/patungan-demo-90s.mp4` di repo (90 detik, caption EN); setelah push: https://github.com/0x36bit/patungan/blob/main/video/patungan-demo-90s.mp4

## Checklist eksternal (butuh sesi Jon/browser, sebelum 30 Des 03.00 WIB)
Status lokal 19 Des: commit champion siap di repo lokal; `gh` di VM belum login
dan repo lokal belum punya remote, jadi push TIDAK bisa dari sini tanpa login baru.
Langkah persis untuk parent browser / Jon:
1. Login GitHub sebagai 0x36bit (browser Jon), buka github.com/0x36bit/patungan.
   Push commit lokal: di VM setelah `gh auth login` (device flow, Jon approve),
   jalankan `git remote add origin https://github.com/0x36bit/patungan.git`
   lalu `git push origin master:main` (branch lokal `master`, repo GitHub `main`). Pastikan `.keys.json` tidak ikut (gitignored;
   cek `git status` + `git ls-files | grep keys` harus kosong).
2. Tunggu Actions CI + Deploy Pages hijau, buka 0x36bit.github.io/patungan/,
   hard-refresh, klik judge mode sekali, buat pool USDC kecil dan bayar demo
   sekali, hubungkan Freighter (Testnet) sekali untuk verifikasi ekstensi asli.
3. Edit submission dorahacks.io/build/55428 (akun x36bit): tempel copy di atas,
   isi field video dengan link video repo (atau upload file mp4 bila form minta),
   pastikan link repo + demo benar, simpan.
4. Verifikasi submission tampil benar (judul, tagline, video, link) sebelum deadline.
5. Kalau menang: Jon siapkan Didit KYC + dokumen pajak (maks. 14 hari).
