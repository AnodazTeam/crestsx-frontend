import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { erc20Abi, type Abi } from "viem";
import { useConfig } from "wagmi";
import { readContract, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { allErrors, errorMessage } from "./errors";
import { useDex } from "./dex";
import { useToasts } from "./toasts";

export type Call = { address: `0x${string}`; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[] };

/**
 * Simulate (to get a decoded error before the wallet opens), send, wait, then refresh every query.
 * Resolves true on success; failures are shown as a toast.
 */
export function useTx() {
  const config = useConfig();
  const qc = useQueryClient();
  const { push, update } = useToasts();
  const { account, chainId } = useDex();

  const send = useCallback(
    async (label: string, call: Call): Promise<boolean> => {
      const id = push({ label, status: "pending" });
      try {
        if (!account) throw new Error("Connect a wallet first.");
        const req = { ...call, abi: [...(call.abi as Abi), ...allErrors], account, chainId } as never;
        const { request } = await simulateContract(config, req);
        const hash = await writeContract(config, request);
        update(id, { status: "submitted", hash });
        const r = await waitForTransactionReceipt(config, { hash, chainId });
        if (r.status !== "success") throw new Error("Transaction reverted");
        update(id, { status: "success" });
        await qc.invalidateQueries();
        return true;
      } catch (e) {
        console.error(e);
        update(id, { status: "error", message: errorMessage(e) });
        return false;
      }
    },
    [account, chainId, config, push, qc, update],
  );

  /** Approve `spender` for `amount` of `token` if the allowance is short. */
  const ensureAllowance = useCallback(
    async (token: `0x${string}`, spender: `0x${string}`, amount: bigint, symbol = "token"): Promise<boolean> => {
      if (!account) return false;
      const allowance = await readContract(config, { address: token, abi: erc20Abi, functionName: "allowance", args: [account, spender], chainId });
      if (allowance >= amount) return true;
      return send(`Approve ${symbol}`, { address: token, abi: erc20Abi, functionName: "approve", args: [spender, amount] });
    },
    [account, chainId, config, send],
  );

  return { send, ensureAllowance };
}
