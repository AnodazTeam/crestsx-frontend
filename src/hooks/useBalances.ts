import { erc20Abi } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { orderBookLensAbi } from "../abi";
import { live, useDex } from "../lib/dex";

export type PoolBalance = { token: `0x${string}`; pool: `0x${string}`; available: bigint; locked: bigint; pendingReward: bigint };

/** Pool balances (available, locked, pending reward) for `tokens`. */
export function usePoolBalances(tokens: `0x${string}`[]) {
  const { dep, account, chainId } = useDex();
  const q = useReadContract({
    address: dep?.orderBookLens,
    abi: orderBookLensAbi,
    functionName: "getBalances",
    args: dep && account ? [dep.factory, account, tokens] : undefined,
    chainId,
    query: { enabled: !!dep && !!account && tokens.length > 0, ...live },
  });
  const map = new Map<string, PoolBalance>();
  for (const b of (q.data ?? []) as readonly PoolBalance[]) map.set(b.token.toLowerCase(), b);
  return map;
}

/** Wallet (ERC-20) balances for `tokens`. */
export function useWalletBalances(tokens: `0x${string}`[]) {
  const { account, chainId } = useDex();
  const q = useReadContracts({
    contracts: tokens.map((t) => ({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [account!], chainId })),
    query: { enabled: !!account && tokens.length > 0, ...live },
  });
  const map = new Map<string, bigint>();
  tokens.forEach((t, i) => {
    const r = q.data?.[i];
    if (r?.status === "success") map.set(t.toLowerCase(), r.result as bigint);
  });
  return map;
}
