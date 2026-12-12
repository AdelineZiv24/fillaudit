# FillAudit — Solana execution-quality & hidden-cost auditor

**What did your Solana swaps really cost you?**

Paste any Solana wallet address. FillAudit pulls its swap history from the
CoinGecko onchain API, benchmarks every fill against the pool's arrival price,
and reports the hidden execution cost: total USD paid vs arrival, basis points
per trade, worst fills, cost distribution, per-DEX breakdown, anomalous-trade
flags, and sandwich-pattern detection — with the methodology and its limits
stated on the page, not buried.

Built for the **Long Tail hackathon** (CoinGecko API × Superteam Earn),
Trading & Financial Markets track.

**▶ Live demo: https://fillaudit-production.up.railway.app** — click either
demo button; no wallet or key needed to see a full audit.
**🎬 Video demo (56s): https://x.com/heyadell_xbt/status/2131242861974962619**

Data by CoinGecko API.

![FillAudit audit result](docs/screenshot-audit.png)

The same wallet can fill very differently by asset. In the demo audit above
(200 trades, 10 Dec 2026), tokenized **NVDAx** (NVIDIA xStock) filled at
**-0.4 bps** volume-weighted vs arrival across 51 trades, while the memecoin
**SI** cost **+36.3 bps** across 149 trades. FillAudit surfaces that contrast
per asset, over time, and in a downloadable share card:

![Hidden cost over time and per-asset execution quality](docs/screenshot-chart-assets.png)

![Share card](docs/screenshot-share-card.png)

## Run it

Requires Node.js 18+. No dependencies to install.

```bash
cp .env.example .env   # put your CoinGecko API key in .env
node server.js
# open http://localhost:3000
```

Wallet endpoints need a CoinGecko **Analyst plan or above** key.
Try it without your own wallet: the two demo buttons on the page audit a real
trader (memecoin vs tokenized NVDAx fills) and a small retail wallet, or open
a shareable link like `http://localhost:3000/?wallet=<address>`.

**No Analyst key?** The demo wallets still work. `public/demo/` ships
recordings of genuine CoinGecko API responses (captured 10 Dec 2026, see
`scripts/record-demo.mjs`); when no key is configured — including if `.env`
still holds the placeholder from `.env.example` — the server serves those
recordings and the UI labels them with their capture date. The same labelled
fallback covers a demo wallet if the live API rejects the key or is down.
They are real numbers, just not live. Auditing any other wallet needs a key.
The audit endpoint is rate-limited per IP with a short result cache, since
each audit spends CoinGecko quota.

## How CoinGecko API is used

CoinGecko data is the product, not an add-on. Every number on screen comes
from these onchain endpoints (network `solana`, header `x-cg-pro-api-key`,
key held server-side only):

| Endpoint | What it powers |
|---|---|
| `GET /onchain/networks/solana/wallets/{address}/trades` | The wallet's swap history (cursor-paginated, up to 500 trades): pool, DEX, fill prices, USD volume, `is_anomalous` |
| `GET /onchain/networks/solana/pools/{pool}/ohlcv/{minute\|hour\|day}` | Arrival-price benchmark candles per pool, oriented to the risk token via `token=base\|quote&currency=usd` |
| `GET /onchain/networks/solana/pools/{pool}/trades` | Recent pool trades for the sandwich-pattern scan (±2 blocks, same wallet both sides) |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Token symbols/names for display; xStock name/coin-id detects tokenized stocks for the per-asset panel |
| `GET /onchain/wallets/{address}/balances?networks=solana` | Holdings value context panel |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | Realized/unrealized PnL context panel |

## How Solana is used

Everything audited lives on Solana: wallet addresses, token mints (including
long-tail assets like tokenized stocks), DEX pools (Raydium, Orca, Meteora,
PumpSwap, …) and transaction hashes, each linked to Solscan for verification.
FillAudit is read-only — no wallet connection, no signatures, no transactions.

## Methodology (short version)

- **Benchmark = arrival price**: the pool's closing price in the candle bucket
  *before* each trade (minute candles for recent activity, hour/day for older;
  fallback to closes up to three buckets back, then the bucket open).
  The gap between fill and arrival is implementation shortfall: price impact +
  pool fees embedded in the fill + market drift since the benchmark. It is not
  pure slippage, and negative cost usually means favourable drift.
- **Second lens**: fill vs the trade bucket's typical price (H+L+C)/3, which
  strips most drift out. Both numbers are always shown; the typical-price
  average is weighted over only the trades that have a same-bucket candle.
- **Risk token**: costs are measured on the non-SOL / non-stablecoin leg
  (SOL in SOL/stable pools, pool base token in token/token pools).
  Stablecoin/stablecoin swaps are unbenchmarked, not zero-cost.
- **Coverage is explicit**: trades without a nearby candle, or in pools beyond
  the 30 highest-volume, are counted as unbenchmarked and excluded from totals.
  Multi-hop routes count once per pool leg. Per-asset rows are keyed by mint
  address, never merged by symbol.
- **Sandwich flags are patterns, not proof**, and only assessable where the
  API's recent pool-trade window covers the trade.

## Project layout

```
server.js        zero-dependency Node server + audit engine (CoinGecko client, benchmarking, sandwich scan)
public/          static frontend (index.html, styles.css, app.js)
public/demo/     recorded demo audits (real API responses, labelled in the UI)
scripts/         record-demo.mjs — re-capture the demo recordings from a keyed server
docs/            README screenshots
.env.example     configuration template — never commit a real key
```

![FillAudit on mobile, recorded-demo mode](docs/screenshot-mobile.png)

## License

MIT
