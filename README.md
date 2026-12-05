# CrestsX front-end

Trading app for the CrestsX order book DEX (contracts in [dex-contracts](https://github.com/AnodazTeam/dex-contracts)): wallet connect, pool deposits and withdrawals, spot order
book trading with a TradingView chart, cross-margin perpetual futures, derivative warrants, referral codes and
depositor rewards.

React + Vite + TypeScript, [wagmi](https://wagmi.sh) and [viem](https://viem.sh). No backend: everything is
read from the chain (`OrderBookLens` for markets, depth, orders and balances; `Trade` events for the chart and
trade history).

Look and feel follow the CrestsX identity from the first version of this repository: the CX mark, Inter, the sky-blue
primary and its light theme (with a dark mode toggle). Colours live in `src/styles.css` and, for charts,
`src/lib/theme.tsx`.

## Quick start (local demo chain)

The local chain and the ABI sync use a checkout of dex-contracts next to this repository (`../dex-contracts`) or
wherever `DEX_CONTRACTS_DIR` points.

```bash
git clone https://github.com/AnodazTeam/dex-contracts ../dex-contracts
(cd ../dex-contracts && npm ci && npx hardhat compile)   # USE_SOLCJS=1 if the native solc download is blocked

npm ci
npm run tv:install -- /path/to/charting_library-master.zip   # optional, see "Chart" below
npm run chain                          # terminal 1: Hardhat node, clock starts 12h in the past
npm run chain:seed                     # terminal 2: deploy + 12h of trades, futures, warrants, referral code
npm run dev                            # http://localhost:5173
```

In MetaMask (or Rabby), add the network `http://127.0.0.1:8545`, chain id 31337, and import Hardhat test
account #1 (`0x7099…79C8`, the seed's "alice", key `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d`).
These keys are public; never use them on a real network. On the Portfolio page the Faucet button mints
demo tokens.

## Real networks

1. Deploy with `scripts/deploy.js` in dex-contracts (see its README). It writes `deployments/<chainId>.json`.
2. `npm run sync` here copies the ABIs and every `deployments/*.json` into `src/abi/` and `src/config/deployments/`.
   Commit both, so the app builds on its own (CI and Vercel do not need the contracts).
3. `npm run build` and host `dist/` anywhere static (`vercel.json` is set up for Vite; set `BASE_PATH=/sub/path/`
   when not served at `/`). Install TradingView in the build environment too, or the fallback chart is used.

Settings (`.env.local`, see `.env.example`):

| Variable | Meaning |
| --- | --- |
| `VITE_DEFAULT_CHAIN_ID` | Chain shown before a wallet connects (default: first deployment) |
| `VITE_RPC_<chainId>` | RPC URL for a chain, e.g. `VITE_RPC_42161=https://...` (default: viem's public RPC) |
| `VITE_LOG_LOOKBACK` | Blocks scanned back for trades when a deployment has no `startBlock` (default 200000) |
| `VITE_LOG_CHUNK` | Max block range per `eth_getLogs` call (default 10000; it shrinks on its own if the RPC refuses) |
| `VITE_DISABLE_TRADINGVIEW=1` | Use the open-source chart even if TradingView is installed |

Trade history and candles come from `Trade` events fetched in the browser. That is fine for a testnet or a
young market; for production volume, put an indexer (e.g. a subgraph) behind `src/lib/fills.ts`.

## Chart

TradingView Advanced Charts is licensed by TradingView and must not be published in a public repository, so it
is not committed: `npm run tv:install -- <zip or folder>` copies `charting_library/` and `datafeeds/` into
`public/` (git-ignored). Without it the app uses [Lightweight Charts](https://github.com/tradingview/lightweight-charts)
(Apache 2.0). Both are fed by the same candles built from on-chain trades (`src/components/Chart.tsx`).

## Layout

| Path | What |
| --- | --- |
| `src/pages/Spot.tsx` | Market bar, chart, order book, recent trades, order form, open orders / history / balances |
| `src/pages/Futures.tsx` | Perp markets, mark and funding, long/short (limit, post-only, market), positions, margin transfer |
| `src/pages/Warrants.tsx` | Series list, write/burn/settle/exercise/claim, payoff preview, new series |
| `src/pages/Portfolio.tsx` | Wallet and pool balances, deposit, withdraw, claim depositor rewards |
| `src/pages/Referral.tsx` | Register codes, share links (`?ref=CODE`), bind a referrer, earnings |
| `src/lib/tx.ts` | Simulate, send, wait, refresh; custom errors decoded into plain messages (`src/lib/errors.ts`) |
| `src/lib/fills.ts` | Incremental `Trade` event scan, candles, 24h stats |
| `scripts/` | ABI sync from dex-contracts, TradingView install, local chain config and seed |

A `?ref=CODE` link is remembered and applied with the visitor's first deposit (`Pool.depositWithCode`).
Approvals are for the exact amount, never unlimited.
