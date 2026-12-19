# Champion iteration log — Patungan (Stellar Hacks: Full Orbit)

Rubric: Working /30 · Innovation /25 · Market /25 · Code /20.
Baseline 2026-12-19: 24+17+20+14 = **75/100**, target 91.
Rule (Jon): iterate up to 100×, stop early only if score plateaus 3 iterations
in a row or deadline hits. Scores are internal estimates (tired-judge lens).

| # | Change | Score before → after |
| --- | --- | --- |
| 1 | Judge mode: 1-click ~60s demo, both paths concurrent, hashes printed, protocol rejections asserted specifically as `op_cannot_claim` (`src/lib/judge.ts`) | 75 → 79 (Working 24→28) |
| 2 | EN/ID toggle, English default for judges, full UI copy parity-tested (`src/lib/i18n.ts`) | 79 → 81 (Market 20→22) |
| 3 | All-or-refund claim gate: Claim unlocks only at full target, re-checked against live Horizon; partial-claim overclaim removed from UI/README, honest disclosure added | 81 → 82 (Innovation 17→18) |
| 4 | Tests 6 → 22 (split shapes, matching, claim gate stroop edge, memo cap, i18n parity, judge steps) + CI workflow + badge | 82 → 85 (Code 14→17) |
| 5 | Live judge-mode verification found a real bug: text memo >28 bytes (long/emoji titles) broke payments. Fixed UTF-8-safe `truncateMemo` + regression test; judge run then passed live in 66s, Pool B deadline tightened 55→48s to land ~60s | 85 → 86 (Working 28→29) |
| 6 | README/SUBMISSION copy: proof table + screenshot + judge instructions in first screen, quantified claims, stale "not published" status fixed, overclaims removed | 86 → 87 (Code 17→18) |
| 7 | Submit-path hardening: protocol rejections no longer retried (faster, clearer errors); bilingual tx error messages | 87 → 87 (plateau 1) |
| 8 | index.html EN title/meta for judges; aria-live on judge steps | 87 → 87 (plateau 2) |
| 9 | `npm run judge` CLI proof + AGENTS.md one-command verify for judges/agents | 87 → 87 (plateau 3 → stop per rule; remaining gaps need browser/wallet session) |

Score after iteration 9: **87/100** (Working 29 + Innovation 18 + Market 22 + Code 18).
Jon explicitly approved continuing the local repo on 2026-12-19 11:48 WIB, so the
remaining gaps were worked locally (iterations 10-16):

| # | Change | Score before → after |
| --- | --- | --- |
| 10 | Pool-id matching: random pid fingerprinted into deadline second + `ptg:<pid>:pay` memo; asset-aware Horizon filter, 2-claimant check | 87 → 88 (Code 18→19) |
| 11 | USDC testnet (Circle issuer): asset picker, demo pay = 1 atomic tx (trustline + DEX strict-receive swap + escrow), claim auto-trustline, Freighter/SEP-7 asset-aware. Proven live: pay `edce893c…`, claim `7eab7bf4…` | 88 → 91 (Innovation 18→20, Market 22→23) |
| 12 | Freighter connect/pay/claim/refund (`@stellar/freighter-api`, lazy-loaded, testnet-only guard, signer-mismatch check, injectable API unit-tested) | 91 → 92 (Code 19→20) |
| 13 | 90s demo video rendered locally (PIL+ffmpeg, real hashes, burned captions + .srt + poster) `video/patungan-demo-90s.mp4`; judge re-run live 59s | 92 → 93 (Market 23→24) |
| 14 | Horizon pagination (5×200) + pure `filterLockedRecords` extracted and tested; 30/30 tests | 93 → 93 (plateau 1) |
| 15 | OG/Twitter meta + poster shipped in dist (`public/og.png`) | 93 → 93 (plateau 2) |
| 16 | README/SUBMISSION/AGENTS proof refresh (USDC, video, honest limits, exact external checklist) | 93 → 93 (plateau 3 → stop per rule) |

Final internal score: **93/100** (Working 29 + Innovation 20 + Market 24 + Code 20).
Remaining gaps (external session only):
- Push + Pages deploy + DoraHacks edit (no GitHub login/remote in VM; exact steps in SUBMISSION.md).
- Freighter verified against mocked API only — one click with the installed extension still needed.
- Fresh EN judge-mode screenshot (needs browser); Innovation capped by no ZK/x402/smart-account tech.
