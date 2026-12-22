import { useQuery } from "@tanstack/react-query";
import { erc20Abi } from "viem";
import { useConfig, useReadContract, useReadContracts } from "wagmi";
import { readContract } from "wagmi/actions";
import { orderBookLensAbi, perpEngineAbi, perpMarketAbi } from "../abi";
import type { Level } from "../components/OrderBook";
import { live, useDex } from "../lib/dex";

export type PerpConfig = {
  market: `0x${string}`;
  asset: `0x${string}`;
  maxLeverage: number;
  maintenanceBps: number;
  makerFeeRate: number;
  takerFeeRate: number;
  maxFundingRateBps: number;
  active: boolean;
};
export type PerpMarketInfo = PerpConfig & { id: number; symbol: string };

/** Every market of the PerpEngine with its config and asset symbol. */
export function usePerpMarkets() {
  const { dep, chainId } = useDex();
  const engine = dep?.perpEngine;
  const { data: count } = useReadContract({ address: engine, abi: perpEngineAbi, functionName: "marketCount", chainId, query: { enabled: !!engine } });
  const n = Number(count ?? 0n);
  const cfgs = useReadContracts({
    contracts: Array.from({ length: n }, (_, i) => ({ address: engine, abi: perpEngineAbi, functionName: "marketConfig", args: [BigInt(i)], chainId })),
    query: { enabled: n > 0 },
  });
  const configs = (cfgs.data ?? []).map((r) => r.result as PerpConfig | undefined);
  const syms = useReadContracts({
    contracts: configs.map((c) => ({ address: c?.asset, abi: erc20Abi, functionName: "symbol", chainId })),
    query: { enabled: configs.length > 0 && configs.every(Boolean) },
  });
  const markets: PerpMarketInfo[] = configs
    .map((c, i) => (c ? { ...c, id: i, symbol: (syms.data?.[i]?.result as string) ?? "?" } : undefined))
    .filter((x): x is PerpMarketInfo => !!x);
  return { markets, isLoading: cfgs.isLoading || (n > 0 && !cfgs.data) };
}

export type PerpOrder = { id: bigint; owner: `0x${string}`; isBuy: boolean; timestamp: bigint; price: bigint; size: bigint; reserved: bigint };
type Node = { owner: `0x${string}`; isBuy: boolean; timestamp: bigint; price: bigint; size: bigint; reserved: bigint; prev: bigint; next: bigint };
/** `walked` is set only on the fallback path: the orders read while walking the top of the book. */
type PerpBook = { bidLevels: Level[]; askLevels: Level[]; walked?: PerpOrder[] };

function toLevels(orders: PerpOrder[], maxLevels: number): Level[] {
  const out: Level[] = [];
  for (const o of orders) {
    const last = out[out.length - 1];
    if (last && last.price === o.price) {
      last.amount += o.size;
      last.orders = (last.orders ?? 0n) + 1n;
    } else {
      if (out.length === maxLevels) break;
      out.push({ price: o.price, amount: o.size, orders: 1n });
    }
  }
  return out;
}

/**
 * Aggregated perp depth for one market. Uses the OrderBookLens perp views (getPerpDepth: one call per side).
 * Lenses deployed before those views existed revert, so it then falls back to walking the linked list one
 * order at a time (at most 40 orders per side).
 */
export function usePerpBook(market: `0x${string}` | undefined, maxLevels = 50, maxOrders = 300) {
  const { dep, chainId } = useDex();
  const config = useConfig();
  const lens = dep?.orderBookLens;
  return useQuery({
    queryKey: ["perpBook", chainId, lens, market, maxLevels, maxOrders],
    enabled: !!market,
    refetchInterval: live.refetchInterval,
    queryFn: async (): Promise<PerpBook> => {
      if (lens) {
        try {
          const depth = (isBuy: boolean) =>
            readContract(config, { address: lens, abi: orderBookLensAbi, functionName: "getPerpDepth", args: [market!, isBuy, BigInt(maxLevels), BigInt(maxOrders)], chainId });
          const [bids, asks] = await Promise.all([depth(true), depth(false)]);
          return { bidLevels: bids.map((l) => ({ ...l })), askLevels: asks.map((l) => ({ ...l })) };
        } catch {
          // Older lens without the perp views: walk the book below.
        }
      }
      const walkLimit = Math.min(maxOrders, 40);
      const side = async (isBuy: boolean) => {
        let id = (await readContract(config, { address: market!, abi: perpMarketAbi, functionName: isBuy ? "bestBid" : "bestAsk", chainId })) as bigint;
        const orders: PerpOrder[] = [];
        while (id !== 0n && orders.length < walkLimit) {
          const n = (await readContract(config, { address: market!, abi: perpMarketAbi, functionName: "getOrder", args: [id], chainId })) as unknown as Node;
          orders.push({ id, owner: n.owner, isBuy: n.isBuy, timestamp: n.timestamp, price: n.price, size: n.size, reserved: n.reserved });
          id = n.next;
        }
        return orders;
      };
      const [bids, asks] = await Promise.all([side(true), side(false)]);
      return { bidLevels: toLevels(bids, maxLevels), askLevels: toLevels(asks, maxLevels), walked: [...bids, ...asks] };
    },
  });
}

/** Open perp orders of the connected user on one market (both sides), via the lens getPerpOrdersOf view. */
export function usePerpOrdersOf(market: `0x${string}` | undefined, maxScan = 500) {
  const { dep, account, chainId } = useDex();
  const lens = dep?.orderBookLens;
  const q = useReadContracts({
    contracts: [true, false].map((isBuy) => ({
      address: lens, abi: orderBookLensAbi, functionName: "getPerpOrdersOf", args: [market!, account!, isBuy, 0n, BigInt(maxScan)], chainId,
    })),
    query: { enabled: !!lens && !!market && !!account, ...live },
  });
  const orders: PerpOrder[] = (q.data ?? []).flatMap((r) => (r.status === "success" ? [...(r.result as unknown as readonly [readonly PerpOrder[], bigint])[0]] : []));
  orders.sort((a, b) => Number(b.timestamp - a.timestamp));
  /** False when the lens is too old to have the perp views. */
  const supported = !(q.data ?? []).some((r) => r.status === "failure");
  return { orders, supported, isLoading: q.isLoading };
}

export type Position = { size: bigint; basis: bigint; fundingIndex: bigint };

/** Margin account of the connected user across all perp markets. */
export function usePerpAccount() {
  const { dep, account, chainId } = useDex();
  const engine = dep?.perpEngine;
  const base = { address: engine, abi: perpEngineAbi, chainId } as const;
  const q = useReadContracts({
    contracts: [
      { ...base, functionName: "collateral", args: [account!] },
      { ...base, functionName: "orderMargin", args: [account!] },
      { ...base, functionName: "equity", args: [account!] },
      { ...base, functionName: "marginRequirements", args: [account!] },
      { ...base, functionName: "freeMargin", args: [account!] },
      { ...base, functionName: "isLiquidatable", args: [account!] },
      { ...base, functionName: "userMarkets", args: [account!] },
    ],
    query: { enabled: !!engine && !!account, ...live },
  });
  const r = (i: number) => q.data?.[i]?.result;
  const ids = (r(6) as readonly bigint[] | undefined) ?? [];
  const pos = useReadContracts({
    contracts: ids.map((id) => ({ ...base, functionName: "positionOf", args: [account!, id] })),
    query: { enabled: ids.length > 0, ...live },
  });
  const req = r(3) as readonly [bigint, bigint] | undefined;
  return {
    collateral: r(0) as bigint | undefined,
    orderMargin: r(1) as bigint | undefined,
    equity: r(2) as bigint | undefined,
    initialMargin: req?.[0],
    maintenanceMargin: req?.[1],
    freeMargin: r(4) as bigint | undefined,
    liquidatable: r(5) as boolean | undefined,
    positions: ids.map((id, i) => ({ marketId: Number(id), ...((pos.data?.[i]?.result as Position | undefined) ?? { size: 0n, basis: 0n, fundingIndex: 0n }) })),
  };
}
