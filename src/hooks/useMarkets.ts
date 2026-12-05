import { useMemo } from "react";
import { useReadContract } from "wagmi";
import { orderBookLensAbi } from "../abi";
import { live, useDex } from "../lib/dex";

export type Market = {
  matchMaker: `0x${string}`;
  baseToken: `0x${string}`;
  quoteToken: `0x${string}`;
  basePool: `0x${string}`;
  quotePool: `0x${string}`;
  baseSymbol: string;
  quoteSymbol: string;
  baseDecimals: number;
  quoteDecimals: number;
  makerFeeRate: bigint;
  takerFeeRate: bigint;
  minOrderQuote: bigint;
  bestBidPrice: bigint;
  bestAskPrice: bigint;
  bidCount: bigint;
  askCount: bigint;
};

export type Token = { address: `0x${string}`; pool: `0x${string}`; symbol: string; decimals: number };

/** Every spot market of the factory (first 200), with token info and top of book. */
export function useMarkets() {
  const { dep, chainId } = useDex();
  const q = useReadContract({
    address: dep?.orderBookLens,
    abi: orderBookLensAbi,
    functionName: "getMarkets",
    args: dep ? [dep.factory, 0n, 200n] : undefined,
    chainId,
    query: { enabled: !!dep, ...live },
  });
  const markets = (q.data ?? []) as readonly Market[];
  const tokens = useMemo(() => {
    const m = new Map<string, Token>();
    for (const k of markets) {
      m.set(k.baseToken.toLowerCase(), { address: k.baseToken, pool: k.basePool, symbol: k.baseSymbol || "?", decimals: k.baseDecimals });
      m.set(k.quoteToken.toLowerCase(), { address: k.quoteToken, pool: k.quotePool, symbol: k.quoteSymbol || "?", decimals: k.quoteDecimals });
    }
    return m;
  }, [markets]);
  return { markets, tokens, isLoading: q.isLoading, error: q.error };
}

export function marketName(m: Pick<Market, "baseSymbol" | "quoteSymbol">) {
  return `${m.baseSymbol || "?"}/${m.quoteSymbol || "?"}`;
}
