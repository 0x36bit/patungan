# Patungan — split bill grup dengan refund otomatis di Stellar

**Patungan** is a group split-bill app for the way Indonesia actually shares costs —
makan bareng (group meals), kos (shared boarding-house bills), arisan, group trips and gifts.
The usual pain: the organizer fronts the money ("nalangin"), chases people in the WhatsApp
group, and if the plan falls through, someone's money is stuck with someone else.

Patungan removes the organizer from custody entirely, using a Stellar-native mechanism:

- Each participant locks their share in a **claimable balance** with two claimants:
  - the **organizer**, with predicate `before_absolute_time(deadline)` — can claim only *before* the deadline;
  - the **payer**, with predicate `not(before_absolute_time(deadline))` — can take their own money back only *after* it.
- If the target is met, the organizer claims everything in one transaction before the deadline.
- If it isn't, every payer refunds **themselves** after the deadline. No organizer approval,
  no server, no custodian — the Stellar protocol enforces both sides, and early/late claims
  are rejected on-chain (`op_cannot_claim`, proven in the e2e run below).

The pool itself lives in the share link (config encoded in the URL hash), and the public
status page reads locked balances straight from Horizon — anyone in the group can verify
who has paid without an account or login.

## Run it (one command)

```bash
npm install && npm run dev
```

Then open the printed local URL. Everything runs against **Stellar testnet**
(Horizon testnet + Friendbot); no real funds, no API keys, no backend.

Try the full flow in ~2 minutes:

1. **Buat patungan** (create): title, total XLM, participant names, deadline.
   Leave the organizer address empty and the browser creates a Friendbot-funded demo
   organizer account (secret kept only in your browser's localStorage, testnet only).
2. Share the link (copy button / WhatsApp). The board on the right is the public status page.
3. Each participant clicks **Bayar pakai akun demo** — a throwaway Friendbot account is
   created in-browser and locks their share in escrow. Or scan the per-participant **QR**
   to open the pool on a phone; a SEP-7 `web+stellar:tx` URI is also provided for
   Stellar wallets (wallet support for SEP-7 `replace` fields varies).
4. Before the deadline, the organizer clicks **Klaim dana terkunci** to claim all locked
   shares in one transaction.
5. To see the refund path, create a pool with the **5 menit** deadline chip, pay one share,
   wait for the deadline, and click **Refund bagian ini** — the payer pulls their own money
   back, and the organizer can no longer claim it.

## Verify

```bash
npm test     # unit tests: split math, URL config, claimable-balance predicates, SEP-7 URI
npm run e2e  # live testnet proof using the exact lib code the UI ships (~2 min)
npm run build
```

### Testnet proof (e2e, app lib code)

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
| Escrow | `createClaimableBalance` (native XLM) with organizer-before / payer-not-before deadline predicates (`src/lib/stellar.ts`). |
| Public status | Horizon `GET /claimable_balances?claimant=<organizer>`, filtered by exact deadline predicates, matched to participants by amount. |
| Pay | In-browser demo account (Friendbot) for judges; per-participant QR deep link + SEP-7 tx URI for real wallets. |
| Claim / refund | `claimClaimableBalance` — organizer claims all locked balances in one tx; payer refunds their own after deadline. |
| UI | Vite + TypeScript, no framework. Receipt-style board ("nota"), Indonesian-first copy. |

## Honest limits (MVP)

- **Testnet + XLM only.** Mainnet and a stablecoin asset (e.g. USDC) are the obvious next
  step; the predicate mechanism is asset-agnostic.
- **Demo accounts are throwaway.** Secrets for demo organizer/payers live in the browser's
  localStorage so judges can run the whole flow without a wallet. Never paste a secret key
  that holds real funds — the app says so in the UI.
- **Matching is by amount + deadline.** Two pools with the same organizer, deadline and
  amounts could cross-match on the status page; a memo/pool-id index is future work.
- **Partial claim is allowed.** The organizer may claim whatever is locked before the
  deadline; unpaid shares simply never enter escrow, and locked-but-unclaimed shares
  become refundable after the deadline. An "all-or-nothing" variant would need the
  organizer to wait for full funding (the UI shows progress toward target).
- **SEP-7 wallet support varies.** The QR deep link always works; the SEP-7 tx URI relies
  on wallet support for `replace` fields.
- No notifications, accounts, or fiat on/off-ramp — deliberately out of scope for the MVP.

## Disclosure

Built during Stellar Hacks: Full Orbit (Dec 2026) with AI assistance (Muse) for code,
tests and copy, directed and reviewed by the author (0x36bit). All on-chain behavior above
was verified live on Stellar testnet; transaction hashes are listed so judges can check
independently rather than trust this README.

## License

MIT
