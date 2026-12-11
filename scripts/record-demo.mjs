// Record the demo audits from a running FillAudit server (which must have a
// real CoinGecko key) into public/demo/. These recordings are genuine API
// responses with a recording timestamp, shipped so judges without an
// Analyst-plan key can still evaluate the product. They are labelled as
// recorded in the UI — never presented as live data.
//
// Usage: node server.js   (in one terminal, key configured)
//        node scripts/record-demo.mjs [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] || 'http://localhost:3000';
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'demo');

const DEMOS = [
  ['G5hPZmfpCG2sv2rRFrfhPit3UjgyoxCsTB8PkbgCZA4T', 'demo-memecoin-trader.json'],
  ['5im56mFH8r2gyFsihg4pHdQbMTzoiAwpJMNuJhz7eanD', 'demo-retail-wallet.json'],
];

fs.mkdirSync(outDir, { recursive: true });
for (const [wallet, file] of DEMOS) {
  const res = await fetch(`${base}/api/audit?wallet=${wallet}&pages=2`);
  const data = await res.json();
  if (!res.ok) throw new Error(`${wallet}: ${data.error || res.status}`);
  if (data.recorded) throw new Error(`${wallet}: server returned a recording, not live data — is the key configured?`);
  const recorded = { ...data, recorded: true, recordedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(outDir, file), JSON.stringify(recorded, null, 1));
  console.log(`${file}: ${data.summary.trades} trades, hidden cost $${data.summary.totalHiddenCostUsd.toFixed(2)}, recorded ${recorded.recordedAt}`);
}
