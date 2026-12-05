import { useQuery } from "@tanstack/react-query";
import { formatUnits, getAbiItem, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { matchMakerAbi, perpMarketAbi } from "../abi";
import { LOG_CHUNK, LOG_LOOKBACK } from "../config/chains";
import { useDex } from "./dex";

/**
 * Trades come from `Trade` events (the contracts do not store trade history). This scans logs from the
 * deployment's startBlock (or LOG_LOOKBACK blocks back) and keeps them in memory, fetching only new blocks
 * on each poll. For production traffic, point this at an indexer instead.
 */
export type Fill = {
  ts: number;
  block: bigint;
  logIndex: number;
  tx: `0x${string}`;
  price: bigint; // 1e18-scaled
  base: bigint; // spot: base raw units; perp: contracts (1e18 = one asset)
  takerIsBuy: boolean;
  maker: `0x${string}`;
  taker: `0x${string}`;
};

export type FillKind = "spot" | "perp";

const spotTrade = getAbiItem({ abi: matchMakerAbi, name: "Trade" });
const perpTrade = getAbiItem({ abi: perpMarketAbi, name: "Trade" });

type Entry = { to: bigint; fills: Fill[]; running?: Promise<Fill[]> };
const cache = new Map<string, Entry>();
const blockTimes = new Map<string, number>();

async function blockTime(client: PublicClient, chainId: number, n: bigint): Promise<number> {
  const k = `${chainId}:${n}`;
  const hit = blockTimes.get(k);
  if (hit !== undefined) return hit;
  const b = await client.getBlock({ blockNumber: n });
  blockTimes.set(k, Number(b.timestamp));
  return Number(b.timestamp);
}

async function getLogsChunked(client: PublicClient, kind: FillKind, address: `0x${string}`, from: bigint, to: bigint) {
  const event = kind === "spot" ? spotTrade : perpTrade;
  const out = [];
  let chunk = LOG_CHUNK;
  for (let a = from; a <= to; ) {
    const b = a + chunk - 1n > to ? to : a + chunk - 1n;
    try {
      out.push(...(await client.getLogs({ address, event, fromBlock: a, toBlock: b })));
      a = b + 1n;
    } catch (e) {
      if (chunk <= 100n) throw e;
      chunk /= 4n; // the RPC refused the range: retry smaller
    }
  }
  return out;
}

async function sync(client: PublicClient, chainId: number, kind: FillKind, address: `0x${string}`, startBlock?: number): Promise<Fill[]> {
  const key = `${chainId}:${address.toLowerCase()}`;
  let e = cache.get(key);
  if (!e) {
    e = { to: -1n, fills: [] };
    cache.set(key, e);
  }
  if (e.running) return e.running;
  const entry = e;
  entry.running = (async () => {
    const latest = await client.getBlockNumber();
    let from = entry.to + 1n;
    if (entry.to < 0n) from = startBlock !== undefined ? BigInt(startBlock) : latest > LOG_LOOKBACK ? latest - LOG_LOOKBACK : 0n;
    if (from > latest) return entry.fills;
    const logs = await getLogsChunked(client, kind, address, from, latest);
    const blocks = [...new Set(logs.map((l) => l.blockNumber!))];
    for (let i = 0; i < blocks.length; i += 25) await Promise.all(blocks.slice(i, i + 25).map((n) => blockTime(client, chainId, n)));
    const fresh: Fill[] = logs.map((l) => {
      const a = l.args as Record<string, unknown>;
      return {
        ts: blockTimes.get(`${chainId}:${l.blockNumber}`)!,
        block: l.blockNumber!,
        logIndex: l.logIndex!,
        tx: l.transactionHash!,
        price: a.price as bigint,
        base: (kind === "spot" ? a.baseAmount : a.size) as bigint,
        takerIsBuy: a.takerIsBuy as boolean,
        maker: a.maker as `0x${string}`,
        taker: a.taker as `0x${string}`,
      };
    });
    entry.to = latest;
    if (fresh.length) entry.fills = [...entry.fills, ...fresh];
    return entry.fills;
  })().finally(() => {
    entry.running = undefined;
  });
  return entry.running;
}

/** All fills of one market, oldest first, refreshed every few seconds. */
export function useFills(kind: FillKind, address: `0x${string}` | undefined) {
  const { chainId, dep } = useDex();
  const client = usePublicClient({ chainId });
  return useQuery({
    queryKey: ["fills", chainId, address],
    queryFn: () => sync(client as PublicClient, chainId, kind, address!, dep?.startBlock),
    enabled: !!client && !!address,
    refetchInterval: 4000,
    staleTime: 2000,
  });
}

/** Direct access for the TradingView datafeed. */
export function fetchFills(client: PublicClient, chainId: number, kind: FillKind, address: `0x${string}`, startBlock?: number) {
  return sync(client, chainId, kind, address, startBlock);
}

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

/** OHLCV buckets of `res` seconds. Empty buckets are skipped. */
export function toCandles(fills: Fill[], res: number, baseDecimals: number): Candle[] {
  const out: Candle[] = [];
  for (const f of fills) {
    const t = Math.floor(f.ts / res) * res;
    const p = Number(formatUnits(f.price, 18));
    const v = Number(formatUnits(f.base, baseDecimals));
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, p);
      last.low = Math.min(last.low, p);
      last.close = p;
      last.volume += v;
    } else {
      out.push({ time: t, open: last ? last.close : p, high: Math.max(p, last ? last.close : p), low: Math.min(p, last ? last.close : p), close: p, volume: v });
    }
  }
  return out;
}

export function lastPrice(fills: Fill[] | undefined): bigint | undefined {
  return fills?.length ? fills[fills.length - 1].price : undefined;
}

/** Price change over the last 24 hours, in percent. */
export function change24h(fills: Fill[] | undefined): { pct: number; high: number; low: number; volume: number } | undefined {
  if (!fills?.length) return undefined;
  const now = fills[fills.length - 1].ts;
  const day = fills.filter((f) => f.ts >= now - 86400);
  const first = Number(formatUnits(day[0].price, 18));
  const last = Number(formatUnits(fills[fills.length - 1].price, 18));
  const prices = day.map((f) => Number(formatUnits(f.price, 18)));
  return {
    pct: ((last - first) / first) * 100,
    high: Math.max(...prices),
    low: Math.min(...prices),
    volume: 0,
  };
}
