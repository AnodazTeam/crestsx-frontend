// Hardhat config for a local demo chain. It reuses the dex-contracts config and starts the chain's clock
// 12 hours in the past, so the seed script can lay down trade history that ends at about "now".
// Run through `npm run chain` (see README); DEX_CONTRACTS_DIR points at the dex-contracts checkout.
const path = require("path");
const root = path.resolve(process.env.DEX_CONTRACTS_DIR || path.join(__dirname, "..", "..", "dex-contracts"));
const base = require(path.join(root, "hardhat.config.js"));

module.exports = {
  ...base,
  paths: { ...base.paths, root },
  networks: {
    ...base.networks,
    hardhat: {
      chainId: 31337,
      initialDate: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
      mining: { auto: true },
    },
  },
};
