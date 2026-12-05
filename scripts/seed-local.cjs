// Local demo chain: deploys mock tokens and the whole DEX, then fills it with 12 hours of spot trades,
// a resting order book, perpetual futures markets, warrant series and a referral code.
//
//   npm run chain        (terminal 1)
//   npm run chain:seed   (terminal 2)
//
// Writes deployments/31337.json in dex-contracts (same shape as scripts/deploy.js, plus `tokens` and `faucet`).
// Dev only: never point this at a real network.
const fs = require("fs");
const path = require("path");
// Runs under `hardhat run` from the dex-contracts folder, which provides the runtime environment.
const hre = require(require.resolve("hardhat", { paths: [process.cwd()] }));

const { ethers, network } = hre;
const E18 = 10n ** 18n;

// Deterministic pseudo random numbers so every run looks the same.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

async function increase(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine", []);
}

const px = (n) => ethers.parseUnits(n.toFixed(2), 18);

async function main() {
  if (network.name !== "localhost" && network.name !== "hardhat") throw new Error("seed-local is for a local chain only");
  const [deployer, alice, bob, carol, dave] = await ethers.getSigners();
  const { chainId } = await ethers.provider.getNetwork();

  // Tokens
  const Mock = await ethers.getContractFactory("MockERC20");
  const usdc = await Mock.deploy("USD Coin", "USDC", 6);
  const wbtc = await Mock.deploy("Wrapped BTC", "WBTC", 8);
  const weth = await Mock.deploy("Wrapped Ether", "WETH", 18);
  const tokens = [usdc, wbtc, weth];
  for (const t of tokens) await t.waitForDeployment();

  // Core (same wiring as scripts/deploy.js)
  const factory = await (await ethers.getContractFactory("Factory")).deploy(deployer.address);
  const poolDeployer = await (await ethers.getContractFactory("PoolDeployer")).deploy(factory.target);
  const mmDeployer = await (await ethers.getContractFactory("MatchMakerDeployer")).deploy(factory.target);
  await factory.setDeployers(poolDeployer.target, mmDeployer.target);
  const lens = await (await ethers.getContractFactory("OrderBookLens")).deploy();
  const referral = await (await ethers.getContractFactory("Referral")).deploy(factory.target, 2000, 1000);
  await factory.setReferral(referral.target);
  await factory.setDepositorShareRate(2000);
  await factory.setDefaultMinOrderQuote(usdc.target, 10n * 10n ** 6n);

  const pools = {};
  for (const t of tokens) {
    await factory.createPool(t.target);
    pools[t.target] = await factory.getPool(t.target);
  }
  await factory.createMatchMaker(wbtc.target, usdc.target);
  await factory.createMatchMaker(weth.target, usdc.target);
  const mmBtc = await ethers.getContractAt("MatchMaker", await factory.getMatchMaker(wbtc.target, usdc.target));
  const mmEth = await ethers.getContractAt("MatchMaker", await factory.getMatchMaker(weth.target, usdc.target));

  // Balances: everyone gets tokens in the wallet and in the pools.
  const amounts = new Map([
    [usdc.target, 10_000_000n * 10n ** 6n],
    [wbtc.target, 200n * 10n ** 8n],
    [weth.target, 3_000n * E18],
  ]);
  for (const s of [alice, bob, carol, dave]) {
    for (const t of tokens) {
      const amt = amounts.get(t.target);
      await t.mint(s.address, amt * 2n);
      await t.connect(s).approve(pools[t.target], ethers.MaxUint256);
      await (await ethers.getContractAt("Pool", pools[t.target])).connect(s).deposit(amt);
    }
  }

  // Referral: Alice owns code ALICE, Bob was referred by her.
  await referral.connect(alice).registerCode(ethers.encodeBytes32String("ALICE"));
  await referral.connect(bob).setReferrer(ethers.encodeBytes32String("ALICE"));

  // 11.5 hours of trades, one step every 5 minutes.
  const markets = [
    { mm: mmBtc, price: 60000, vol: 0.004, size: () => ethers.parseUnits((0.05 + rand() * 0.6).toFixed(4), 8) },
    { mm: mmEth, price: 3000, vol: 0.005, size: () => ethers.parseUnits((0.5 + rand() * 8).toFixed(3), 18) },
  ];
  const steps = 138;
  console.log(`Seeding ${steps} steps of trades...`);
  for (let i = 0; i < steps; i++) {
    for (const m of markets) {
      const trades = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < trades; k++) {
        m.price *= 1 + (rand() - 0.49) * m.vol;
        const p = px(m.price);
        const amount = m.size();
        const takerBuys = rand() < 0.5;
        await m.mm.connect(alice).placeLimitOrder(!takerBuys, p, amount, 0);
        await m.mm.connect(bob).placeLimitOrder(takerBuys, p, amount, 0);
      }
    }
    await increase(300);
  }

  // Resting book around the last price.
  for (const m of markets) {
    for (let i = 1; i <= 15; i++) {
      const maker = i % 2 ? alice : carol;
      await m.mm.connect(maker).placeLimitOrder(false, px(m.price * (1 + 0.0006 * i + rand() * 0.0003)), m.size(), 0);
      await m.mm.connect(maker).placeLimitOrder(true, px(m.price * (1 - 0.0006 * i - rand() * 0.0003)), m.size(), 0);
    }
  }

  // Oracles, futures and warrants.
  const Twap = await ethers.getContractFactory("SpotTwapOracle");
  const perpOracle = await Twap.deploy(factory.target, usdc.target, 300, 3600, ethers.ZeroAddress, 0);
  const warrantOracle = await Twap.deploy(factory.target, usdc.target, 1800, 0, ethers.ZeroAddress, 0);
  for (const [asset, mm] of [[wbtc, mmBtc], [weth, mmEth]]) {
    await perpOracle.setMarket(asset.target, mm.target);
    await warrantOracle.setMarket(asset.target, mm.target);
  }

  const engine = await (await ethers.getContractFactory("PerpEngine")).deploy(factory.target, usdc.target, perpOracle.target);
  const pmd = await (await ethers.getContractFactory("PerpMarketDeployer")).deploy(engine.target);
  await engine.setMarketDeployer(pmd.target);
  await factory.setPerpEngine(engine.target);
  const cfg = (asset) => ({
    market: ethers.ZeroAddress, asset, maxLeverage: 20, maintenanceBps: 5000,
    makerFeeRate: 20, takerFeeRate: 50, maxFundingRateBps: 100, active: true,
  });
  await engine.addMarket(cfg(wbtc.target));
  await engine.addMarket(cfg(weth.target));
  for (const s of [carol, dave, alice]) await engine.connect(s).deposit(500_000n * 10n ** 6n);
  const perps = [];
  for (let id = 0; id < 2; id++) {
    const c = await engine.marketConfig(id);
    const pm = await ethers.getContractAt("PerpMarket", c.market);
    const mark = Number(ethers.formatUnits(await engine.markPrice(id), 18));
    const unit = id === 0 ? 0.05 : 1;
    for (let i = 1; i <= 12; i++) {
      const size = ethers.parseUnits((unit * (1 + rand() * 4)).toFixed(4), 18);
      await pm.connect(carol).placeOrder(false, px(mark * (1 + 0.0008 * i)), size, 0, 0);
      await pm.connect(carol).placeOrder(true, px(mark * (1 - 0.0008 * i)), size, 0, 0);
    }
    // Dave opens a long, Alice a short, by taking the top of the book.
    await pm.connect(dave).placeOrder(true, px(mark * 1.01), ethers.parseUnits((unit * 3).toFixed(4), 18), 1, 0);
    await pm.connect(alice).placeOrder(false, px(mark * 0.99), ethers.parseUnits((unit * 2).toFixed(4), 18), 1, 0);
    perps.push({ marketId: id, market: c.market, asset: c.asset });
  }

  const wf = await (await ethers.getContractFactory("WarrantFactory")).deploy(factory.target, warrantOracle.target);
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const series = [
    [wbtc.target, usdc.target, true, px(65000), now + 7 * 86400, 10n ** 6n],
    [wbtc.target, usdc.target, false, px(55000), now + 7 * 86400, 10n ** 6n],
    [weth.target, usdc.target, true, px(3300), now + 14 * 86400, 10n ** 16n],
  ];
  for (const s of series) await wf.createSeries(...s);
  await wbtc.connect(alice).approve(wf.target, ethers.MaxUint256);
  await usdc.connect(alice).approve(wf.target, ethers.MaxUint256);
  await weth.connect(alice).approve(wf.target, ethers.MaxUint256);
  const fair = [12, 6, 4];
  for (let id = 0; id < series.length; id++) {
    await wf.connect(alice).mint(id, 1000n * E18);
    const s = await wf.getSeries(id);
    const mm = await ethers.getContractAt("MatchMaker", await factory.getMatchMaker(s.token, usdc.target));
    for (let i = 1; i <= 6; i++) {
      await mm.connect(alice).placeLimitOrder(false, px(fair[id] * (1 + 0.02 * i)), 20n * E18, 0);
    }
    // Bob holds some USDC in the warrant market's quote pool already; buy a few warrants.
    await mm.connect(bob).placeLimitOrder(true, px(fair[id] * 1.03), 10n * E18, 0);
    for (let i = 1; i <= 6; i++) {
      await mm.connect(carol).placeLimitOrder(true, px(fair[id] * (1 - 0.02 * i)), 20n * E18, 0);
    }
  }

  // Bring the chain clock up to the wall clock, so the chart's last candle is "now".
  const last = (await ethers.provider.getBlock("latest")).timestamp;
  const gap = Math.floor(Date.now() / 1000) - last;
  if (gap > 0) await increase(gap);

  const all = await factory.allMatchMakersLength();
  const out = {
    chainId: Number(chainId),
    network: network.name,
    deployedAt: new Date().toISOString(),
    factory: factory.target,
    poolDeployer: poolDeployer.target,
    matchMakerDeployer: mmDeployer.target,
    orderBookLens: lens.target,
    referral: referral.target,
    referralTier0: { share: 2000, rebate: 1000 },
    depositorShareRate: 2000,
    feeTo: deployer.address,
    pools,
    markets: [
      { base: wbtc.target, quote: usdc.target, matchMaker: mmBtc.target },
      { base: weth.target, quote: usdc.target, matchMaker: mmEth.target },
    ],
    perpOracle: perpOracle.target,
    warrantOracle: warrantOracle.target,
    perpEngine: engine.target,
    perpMarketDeployer: pmd.target,
    warrantFactory: wf.target,
    startBlock: 0,
    faucet: true,
    tokens: await Promise.all(tokens.map(async (t) => ({ address: t.target, symbol: await t.symbol(), decimals: Number(await t.decimals()) }))),
  };
  const dir = path.join(hre.config.paths.root, "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${chainId}.json`), JSON.stringify(out, null, 2) + "\n");
  console.log(`Seeded ${all} spot markets, ${perps.length} perp markets, ${series.length} warrant series.`);
  console.log(`Saved deployments/${chainId}.json. Test wallets (Hardhat default keys): alice ${alice.address}, bob ${bob.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
