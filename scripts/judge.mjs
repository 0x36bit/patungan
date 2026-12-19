// CLI judge mode: same one-click proof as the web UI, from a terminal.
//   npm run judge
// Both paths live on Stellar testnet in ~60s; prints every tx hash.
import { runJudgeDemo } from '../src/lib/judge.ts';

const t0 = Date.now();
const result = await runJudgeDemo((e) => {
  const s = ((Date.now() - t0) / 1000).toFixed(1).padStart(5);
  const extra = [e.note === 'rejected' ? 'rejected by protocol ✓' : '', ...(e.hashes ?? [])]
    .filter(Boolean).join(' ');
  console.log(`${s}s ${e.step.padEnd(13)} ${e.state}${extra ? '  ' + extra : ''}`);
});
console.log(`\nDone in ${Math.round(result.elapsedMs / 1000)}s — both paths proven on Stellar testnet.`);
console.log('Verify any hash at https://stellar.expert/explorer/testnet/tx/<hash>');
