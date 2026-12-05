import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import type { Chain } from "viem";
import { knownChains, rpcUrl, supportedChains } from "./config/chains";

const chains = (supportedChains.length ? supportedChains : knownChains.slice(-1)) as [Chain, ...Chain[]];

export const config = createConfig({
  chains,
  // EIP-6963 discovery lists every browser wallet (MetaMask, Rabby, Coinbase, OKX, ...).
  connectors: [injected()],
  transports: Object.fromEntries(chains.map((c) => [c.id, http(rpcUrl(c.id), { batch: true })])),
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
