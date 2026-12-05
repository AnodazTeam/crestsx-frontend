import { createContext, useContext, type ReactNode } from "react";
import { useChainId, useConnection } from "wagmi";
import { defaultChainId, deployments, type Deployment } from "../config/chains";

type DexCtx = {
  /** Chain the app reads from: the wallet's chain when the DEX is deployed there, else the default. */
  chainId: number;
  dep: Deployment | undefined;
  /** Wallet connected to a chain without a deployment. */
  wrongNetwork: boolean;
  account: `0x${string}` | undefined;
};

const Ctx = createContext<DexCtx | null>(null);

export function DexProvider({ children }: { children: ReactNode }) {
  const { address, isConnected, chainId: walletChain } = useConnection();
  const configChain = useChainId();
  const wrongNetwork = isConnected && walletChain !== undefined && !deployments[walletChain];
  const chainId = isConnected && walletChain && deployments[walletChain] ? walletChain : deployments[configChain] ? configChain : defaultChainId;
  return (
    <Ctx.Provider value={{ chainId, dep: deployments[chainId], wrongNetwork, account: isConnected && !wrongNetwork ? address : undefined }}>
      {children}
    </Ctx.Provider>
  );
}

export function useDex() {
  const c = useContext(Ctx);
  if (!c) throw new Error("DexProvider missing");
  return c;
}

/** Poll reads every few seconds; a block-based refresh would need a websocket RPC. */
export const live = { refetchInterval: 4000 } as const;
