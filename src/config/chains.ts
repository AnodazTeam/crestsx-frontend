import { defineChain, type Chain } from "viem";
import {
  arbitrum, arbitrumSepolia, avalanche, base, baseSepolia, bsc, bscTestnet, mainnet, optimism, polygon, sepolia,
} from "viem/chains";

/** Shape of deployments/<chainId>.json written by scripts/deploy.js (and the local seed script). */
export type Deployment = {
  chainId: number;
  network?: string;
  factory: `0x${string}`;
  orderBookLens: `0x${string}`;
  referral?: `0x${string}`;
  pools?: Record<string, `0x${string}`>;
  markets?: { base: `0x${string}`; quote: `0x${string}`; matchMaker: `0x${string}` }[];
  perpOracle?: `0x${string}`;
  warrantOracle?: `0x${string}`;
  perpEngine?: `0x${string}`;
  /** Community liquidation vault for the PerpEngine (scripts/deploy.js with DEPLOY_PERPS=1). */
  perpVault?: `0x${string}`;
  warrantFactory?: `0x${string}`;
  /** Block the factory was deployed in; event scans start here. */
  startBlock?: number;
  /** Local demo only: tokens are MockERC20s anyone can mint. */
  faucet?: boolean;
  tokens?: { address: `0x${string}`; symbol: string; decimals: number }[];
};

export const localhost = defineChain({
  id: 31337,
  name: "Localhost",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
});

// The chains in config/chains.js, plus a local Hardhat node.
export const knownChains: Chain[] = [
  mainnet, sepolia, bsc, bscTestnet, polygon, base, baseSepolia, optimism, arbitrum, arbitrumSepolia, avalanche, localhost,
];

const files = import.meta.glob<Deployment>("./deployments/*.json", { eager: true, import: "default" });
export const deployments: Record<number, Deployment> = {};
for (const d of Object.values(files)) deployments[d.chainId] = d;

// Show the local chain only in dev, or when it is the only deployment.
const isDev = import.meta.env.DEV;
export const supportedChains = knownChains.filter(
  (c) => deployments[c.id] && (c.id !== 31337 || isDev || Object.keys(deployments).length === 1),
);

export const defaultChainId: number =
  Number(import.meta.env.VITE_DEFAULT_CHAIN_ID) || supportedChains[0]?.id || 31337;

/** RPC override per chain: VITE_RPC_<chainId>=https://... */
export function rpcUrl(chainId: number): string | undefined {
  return (import.meta.env as Record<string, string | undefined>)[`VITE_RPC_${chainId}`];
}

/** How many blocks back to scan for events when a deployment has no startBlock. */
export const LOG_LOOKBACK = BigInt(import.meta.env.VITE_LOG_LOOKBACK ?? 200_000);
/** Largest block range for one eth_getLogs call (public RPCs often cap it). */
export const LOG_CHUNK = BigInt(import.meta.env.VITE_LOG_CHUNK ?? 10_000);
