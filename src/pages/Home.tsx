import { useReadContract } from "wagmi";
import { factoryAbi } from "../abi";
import { usePerpMarkets } from "../hooks/usePerps";
import { useMarkets } from "../hooks/useMarkets";
import { useDex } from "../lib/dex";
import { go } from "../lib/route";

const icon = (d: string) => (
  <svg width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    <path d={d} />
  </svg>
);

const FEATURES = [
  { to: "trade", title: "On-chain order book", text: "Limit and market orders matched by price-time priority, fully on chain. Deposit once into a pool and trade every market that uses the token.", icon: "M3 3v18h18M7 14l4-4 3 3 5-6" },
  { to: "futures", title: "Perpetual futures", text: "Cross-margin perpetuals up to the market's maximum leverage, priced from our own spot market, with funding every hour.", icon: "M13 10V3L4 14h7v7l9-11h-7z" },
  { to: "warrants", title: "Derivative warrants", text: "Fully collateralised, cash-settled calls and puts that trade like any token on the spot order book. No margin calls.", icon: "M9 12l2 2 4-4m5.6-4A12 12 0 0 1 12 3a12 12 0 0 1-8.6 3A12 12 0 0 0 3 9c0 5.6 3.8 10.3 9 11.6 5.2-1.3 9-6 9-11.6 0-1-.1-2-.4-3z" },
  { to: "pools", title: "Earn as a depositor", text: "Everyone with a pool balance shares in the protocol's trading fees, pro rata. Claim any time; withdrawals pay rewards first.", icon: "M12 8c-1.7 0-3 .9-3 2s1.3 2 3 2 3 .9 3 2-1.3 2-3 2m0-8c1.1 0 2.1.4 2.6 1M12 8V7m0 1v8m0 0v1m0-1c-1.1 0-2.1-.4-2.6-1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" },
  { to: "referral", title: "Referral rewards", text: "Share your code: your traders get a fee rebate and you earn a share of their fees, paid straight into your pool balance.", icon: "M17 20h5v-2a3 3 0 0 0-5.4-1.8M17 20H7m10 0v-2c0-.7-.1-1.3-.4-1.8M7 20H2v-2a3 3 0 0 1 5.4-1.8M7 20v-2c0-.7.1-1.3.4-1.8m0 0a5 5 0 0 1 9.2 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" },
  { to: "trade", title: "Non-custodial", text: "Funds sit in pool contracts that only you can withdraw from. Withdrawals and cancels work even while trading is paused.", icon: "M12 15v2m-6 4h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2zm10-10V7a4 4 0 0 0-8 0v4h8z" },
];

export function Home() {
  const { dep, chainId } = useDex();
  const { markets, tokens } = useMarkets();
  const { markets: perps } = usePerpMarkets();
  const { data: share } = useReadContract({ address: dep?.factory, abi: factoryAbi, functionName: "depositorShareRate", chainId, query: { enabled: !!dep } });
  return (
    <div className="home">
      <section className="hero">
        <h1>
          The order book DEX
          <br />
          <span>for spot, futures and warrants</span>
        </h1>
        <p>
          Trade on a fully on-chain central limit order book, go long or short with cross-margin perpetuals, and earn a share of
          trading fees just by holding a balance in the pools.
        </p>
        <div className="cta">
          <button className="primary" onClick={() => go("trade")}>Start trading</button>
          <button className="outline" onClick={() => go("pools")}>Deposit and earn</button>
        </div>
      </section>
      <section className="section alt">
        <h2>Why CrestsX?</h2>
        <div className="features">
          {FEATURES.map((f) => (
            <div key={f.title} className="feature" onClick={() => go(f.to)}>
              <div className="feature-icon">{icon(f.icon)}</div>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="section tint">
        <div className="stats">
          <div><strong>{markets.length}</strong><span className="muted">Spot markets</span></div>
          <div><strong>{perps.length}</strong><span className="muted">Futures markets</span></div>
          <div><strong>{tokens.size}</strong><span className="muted">Listed tokens</span></div>
          <div><strong>{share !== undefined ? `${Number(share) / 100}%` : "-"}</strong><span className="muted">Fees shared with depositors</span></div>
        </div>
      </section>
      <footer className="footer">
        <div className="footer-inner">
          <a className="brand" href="#/">
            <span className="brand-mark">CX</span>
            <span className="brand-name">CrestsX</span>
          </a>
          <span>© {new Date().getFullYear()} CrestsX</span>
        </div>
      </footer>
    </div>
  );
}
