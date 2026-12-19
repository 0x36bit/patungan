# Stellar Hacks: Full Orbit — Plan (Phase 1, 18 Des 2026)

Akun: DoraHacks `x36bit` (sudah ada). Identitas publik: 0x36bit.
Status: riset + ide terkunci. Registrasi/join hackathon BELUM dilakukan
(butuh live browser login DoraHacks — delegasikan ke browser task).
Tidak ada pembayaran, tidak ada posting atas nama Jon.

## Aturan terverifikasi (halaman resmi DoraHacks, dicek 18 Des 2026)

- Sumber: https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail
- Tema terbuka, tanpa tema/tech wajib. Apa pun di Stellar: payments,
  DeFi, agent, game, tooling, atau gabungan track "mixtape" 2026
  (ZK, smart-account delegation, agent payments x402/MPP, stablecoin
  baru, cross-chain, RWA, oracle, dll).
- Submission dibuka 14 Des 2026, deadline **29 Des 2026 20:00 UTC =
  30 Des 2026 03:00 WIB**. Target internal submit 27 Des (buffer 2 hari).
- Hadiah $10.000 dibayar XLM, top 10: $3.000 / $2.000 / $1.250 /
  $1.000 / $750 / $400 x5 (6–10). Satu hadiah per proyek. Kalau entry
  eligible <10, sisa hadiah tidak diberikan (sumber sekunder).
- Syarat submit ringan:
  1. Repo open-source publik (GitHub/GitLab/Bitbucket) + README jelas:
     apa, untuk siapa, cara run. Bagian mock/unfinished wajib jujur.
  2. Sesuatu yang jalan di Stellar testnet ATAU mainnet; sertakan
     contract ID / tx hash buat verifikasi juri.
  3. Instruksi run jelas (satu command demo) di README/AGENTS.md,
     atau live link. Demo video opsional.
- Rubrik /100: Working product 30, Innovation 25, Market fit 25,
  Code quality 20. Hanya kerja selama hackathon yang dinilai; yang
  tidak bisa dikonfirmasi juri = dianggap tidak ada; seri dimenangkan
  skor Working product lebih tinggi; gaming judging = diskualifikasi.
- Pemenang (sumber sekunder, perlu konfirmasi di Official Rules):
  payee lolos cek ID + selfie Didit dan kirim W-9/W-8BEN dalam 14 hari.
  Ini langkah Jon sendiri kalau menang (KYC/payout), bukan blocker build.
- Halaman Official Rules (/rules) gagal di-fetch dari sini (405);
  TIDAK ditemukan aturan human-only/larangan AI di halaman detail.
  Kompetitor yang sudah publik terang-terangan menulis "AI-assisted
  build" (lihat teardown). Tetap: verifikasi /rules di live browser
  sebelum submit, dan tulis disclosure AI-assisted di README.
- Registrasi gratis (Eventbrite $0; DoraHacks join tanpa fee teramati).

## Competitor teardown (lapangan per 18 Des)

- Peserta terdaftar masih kecil di listing publik (~18 di satu agregator,
  estimasi proyek ~1 saat dicek) — tapi angka agregator tidak andal;
  entry nyata sudah bermunculan di web. Lapangan jauh lebih sepi dari
  make.fun (1.797 submission). Top 10 realistis untuk produk yang
  benar-benar jalan end-to-end.
- Entry publik yang sudah terlihat (jangan ditiru):
  - **FORKPOINT** — pool pre-order grup dengan dua transaksi
    pre-authorized satu sequence number (payout ATAU refund, protokol
    yang menjamin). Kuat di innovation + bukti testnet 80/80 checks.
    Pelajaran: bukti on-chain + angka uji = skor working product.
  - **KirimLink** — payment link + QR SEP-7 untuk freelancer Indonesia.
    Pelajaran: angle Indonesia/freelancer sudah dipakai untuk
    payment-link polos; jangan bikin payment link generik lagi.
- Pola generik yang akan ramai (hindari): payment link/QR polos,
  escrow generik, private-payment wallet clone, dashboard DeFi,
  agent x402 tanpa guardrail nyata, game tanpa kaitan Stellar.
- Standar pemenang Stellar Hacks sebelumnya: produk live di testnet,
  mekanisme khas Stellar yang tidak bisa dipindah chain lain begitu
  saja, cerita pengguna konkret. Juri clone & run sendiri.

## Ide terkunci: Patungan — split bill grup dengan refund otomatis

Satu kalimat: aplikasi patungan (makan bareng, kos, arisan kecil,
trip) di mana tiap peserta membayar bagiannya ke **claimable balance**
Stellar dengan deadline; organizer hanya bisa klaim sebelum deadline,
dan kalau target tidak tercapai, tiap pembayar bisa menarik kembali
uangnya sendiri setelah deadline — tanpa organizer memegang dana,
tanpa server kustodian.

Mekanisme khas Stellar (inti inovasi):
- Tiap pembayaran = `createClaimableBalance` dengan dua claimant:
  organizer `before_absolute_time(deadline)`, pembayar
  `not(before_absolute_time(deadline))`. Protokol yang menegakkan
  refund, bukan janji aplikasi.
- Link/QR per peserta via SEP-7 `web+stellar:pay` (nominal + memo
  patungan), bisa dibayar wallet Stellar apa pun.
- Status patungan dibaca langsung dari Horizon (claimable balances +
  tx), jadi halaman status publik bisa diverifikasi siapa pun tanpa
  login — cocok buat grup WhatsApp.
- Demo testnet: Friendbot fund akun demo, buat patungan 4 orang,
  3 bayar, organizer klaim; skenario kedua target gagal, pembayar
  refund sendiri. Semua tx hash ditampilkan di UI + README.

Kenapa bisa top 10 (petakan ke rubrik):
- Working product 30: satu flow sempit, jalan penuh di testnet dalam
  <2 menit buat juri; tidak bergantung API berbayar/mainnet.
- Innovation 25: claimable-balance predicate sebagai mesin
  "all-or-refund" patungan belum jadi pola umum; beda dari payment
  link (KirimLink) dan pre-order pool sequence-number (FORKPOINT):
  ini multi-payer, per-pembayar refund mandiri, tanpa pre-signing.
- Market fit 25: patungan adalah perilaku harian Indonesia (makan,
  kos, arisan, patungan kado/trip); pengguna jelas, masalah nyata
  (organizer nalangin / uang nyangkut). UI Bahasa Indonesia + Inggris.
- Code quality 20: repo kecil terstruktur, test unit untuk predicate
  + split math, README jujur soal batas (testnet, XLM dulu; USDC
  testnet sebagai stretch), disclosure AI-assisted.

Scope MVP (cut list tegas):
- Wajib: buat patungan (judul, total, peserta+nominal, deadline),
  link status publik, QR SEP-7 per peserta, bayar via akun demo
  testnet in-browser (key hanya di memori sesi demo) + opsi paste
  tx hash, klaim organizer, refund pembayar, daftar tx hash.
- Stretch bila waktu: aset USDC testnet, Freighter connect,
  notifikasi link WhatsApp (wa.me share), demo video 90 detik.
- Ditolak: mainnet, kustodi dana asli, akun/login, database server
  (state dari URL + Horizon), token sendiri, DeFi/yield.

Tech (gratis semua): TypeScript + Vite (static, deploy GitHub Pages),
@stellar/stellar-sdk, Horizon testnet + Friendbot, qrcode lib.
Repo publik baru di GitHub 0x36bit (dibuat saat build mulai; kerja
selama periode hackathon saja yang dinilai).

## Milestone (WIB)

- 18–19 Des: join hackathon di DoraHacks (browser task, akun x36bit);
  verifikasi /rules; scaffold repo + spike claimable balance testnet
  (create/claim/refund terbukti dengan tx hash).
- 20–22 Des: MVP flow penuh + UI status publik + QR SEP-7.
- 23–24 Des: polish, test, README (How to run satu command),
  screenshot; uji clone bersih seperti juri.
- 25–26 Des: stretch (USDC testnet / Freighter) hanya bila MVP stabil;
  demo video opsional.
- **27 Des: submit di DoraHacks** (buffer 2 hari dari deadline
  30 Des 03:00 WIB). 28–29 Des: hanya perbaikan bila ada masalah.
- Kalau menang: Jon sendiri yang KYC Didit + W-8BEN (14 hari) dan
  terima XLM; Muse siapkan checklist-nya.

## Blocker / risiko

1. Registrasi/join + baca /rules: butuh live browser (login DoraHacks
   x36bit). Belum dilakukan di Phase 1 ini.
2. KYC payout hanya bila menang — langkah Jon, bukan sekarang.
3. Risiko teknis utama: predicate claimable balance salah arah =
   dana testnet terkunci; mitigasi spike + test sebelum UI.
4. Jangan pakai wallet berisi dana asli; demo murni testnet Friendbot.

## Update spike 18 Des 2026 — claimable balance TERBUKTI di testnet

Registrasi DoraHacks x36bit selesai (info parent). Spike `spike.mjs`
(@stellar/stellar-sdk, Horizon testnet, 3 akun Friendbot; key hanya di
`.keys.json` gitignored mode 600, tidak pernah dicetak/commit).
Hasil mentah: `spike-results.json` (gitignored). Semua tx terverifikasi
`successful=true` di Horizon testnet:

- Pool A (organizer klaim sebelum deadline): payer1 create claimable
  balance 10 XLM, claimants organizer `before_absolute_time(deadline)` +
  payer `not(before_absolute_time(deadline))`.
  - create: `3cb0712cafd72c2358be05aeeef0c2f57ed638db23df72853fd13ea2db030d83`
  - refund payer sebelum deadline: DITOLAK protokol (`op_cannot_claim`)
  - organizer claim: `77626986da69c3f7606e626be3282e14199ddf8bbc6fe651266089d41e94fa85`
- Pool B (target gagal, payer refund setelah deadline 30 dtk):
  - create 5 XLM: `b886e6735396109eb1fcc4cba60dbb1fe77d07500e09bce7e9f463b0c3c39131`
  - refund payer sebelum deadline: ditolak; klaim organizer setelah
    deadline: ditolak
  - payer refund sendiri: `03f7681109741f9fb6dd96032665fcdbe690ebd7ffa82a82e48dccc4c5a8acef`
- Akun demo publik: organizer `GBBZT7SNJLOIS32KCQOFFIQ2C3BTQSGP334VP2HII7NQ43ZRUSGFUU2X`,
  payer1 `GA2JQEE6XAWLE4QTEBPK5EXFLLONZUZKAF37NIZOLM6EMQNZXGKHUHTY`,
  payer2 `GAE4M4U6SABQOSAF6JH7SVEOPD54CDSQNUDULUY62ZFQ6ORZOIMPENV3`.
- Temuan: Horizon testnet dari VM ini sering `fetch failed` sesaat;
  retry 3-5x untuk read/submit menyelesaikan (penolakan tx asli tidak
  di-retry). Predicate arah benar dua-duanya; risiko teknis utama
  milestone 18-19 Des tertutup.
- Berikutnya MVP 20-22 Des: scaffold Vite+TS, buat patungan + link
  status dari Horizon, QR SEP-7 per peserta, bayar akun demo in-browser,
  klaim/refund UI, daftar tx hash; repo publik GitHub 0x36bit.

## Update MVP 18 Des 2026 — Patungan jalan end-to-end

- App Vite+TS vanilla di folder ini: buat patungan (config di URL hash),
  board status publik dari Horizon testnet, QR deep-link per peserta +
  URI SEP-7 tx, bayar akun demo Friendbot in-browser, klaim organizer,
  refund pembayar setelah deadline, daftar tx hash + link explorer.
- `npm test` 6/6 lolos; `npm run build` bersih; `npm run e2e` bukti live
  testnet pakai lib app yang sama: Pool A 3/4 bayar → refund dini ditolak
  → organizer klaim `195ae34c...`; Pool B deadline lewat → klaim organizer
  ditolak → payer refund `b059aa16...`. Detail + hash lengkap di README.
- Screenshot: `screenshots/board-desktop.png`, `board-mobile.png`
  (status asli Horizon: terkunci 20 XLM dari 2/4 peserta).
- Repo lokal git-ready (`.keys.json`, `spike-results.json`, `dist/`,
  `node_modules/` gitignored). Publish GitHub 0x36bit + submit DoraHacks
  belum dilakukan (butuh sesi login Jon / browser task) — target internal
  submit 27 Des, deadline 30 Des 03.00 WIB.
- Sisa polish/stretch: USDC testnet, Freighter connect, demo video,
  verifikasi /rules DoraHacks di live browser sebelum submit.
