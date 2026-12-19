# Patungan — run / verify (for judges and agents)

- Demo (no install): https://0x36bit.github.io/patungan/ → click
  "▶ Run the ~60-second judge demo". English UI, EN/ID toggle top-right.
- Local UI: `npm install && npm run dev`
- Terminal proof, same judge flow: `npm run judge` (~60 s, Stellar testnet,
  throwaway Friendbot accounts, prints all tx hashes)
- Unit tests: `npm test` (30 tests)
- USDC proof: `npm run usdc-proof` (trustline + DEX swap + escrow + claim, live testnet)
- Demo video: `video/patungan-demo-90s.mp4` (90 s; re-render `python3 scripts/make-video.py`)
- Longer e2e proof: `npm run e2e`
- Build: `npm run build`

Everything is Stellar **testnet** only; no real funds, no API keys, no
backend. Demo secrets are throwaway and never leave the browser tab /
process memory. Honest MVP limits are in README.md ("Honest limits").
