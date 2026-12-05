import { useState } from "react";
import { useReadContracts } from "wagmi";
import { orderBookLensAbi } from "../abi";
import { Chart } from "../components/Chart";
import { DepositModal } from "../components/DepositModal";
import { MarketSelect } from "../components/MarketSelect";
import { OrderBook, type Level } from "../components/OrderBook";
import { RecentTrades } from "../components/RecentTrades";
import { SpotOrderForm } from "../components/SpotOrderForm";
import { SpotUserPanel } from "../components/SpotUserPanel";
import { usePoolBalances } from "../hooks/useBalances";
import { marketName, useMarkets, type Market } from "../hooks/useMarkets";
import { live, useDex } from "../lib/dex";
import { change24h, lastPrice, useFills } from "../lib/fills";
import { fmtFee, fmtNum, fmtPrice, priceDigits, toNum } from "../lib/format";
import { go } from "../lib/route";

export function Spot({ id }: { id?: string }) {
  const { markets, isLoading } = useMarkets();
  const m = markets.find((x) => x.matchMaker.toLowerCase() === id?.toLowerCase()) ?? markets[0];
  if (isLoading) return <div className="empty page">Loading markets…</div>;
  if (!m) return <div className="empty page">No spot markets on this network yet.</div>;
  return <SpotMarket key={m.matchMaker} m={m} markets={markets} />;
}

function SpotMarket({ m, markets }: { m: Market; markets: readonly Market[] }) {
  const { dep, chainId } = useDex();
  const [picked, setPicked] = useState<bigint>();
  const [modal, setModal] = useState<{ token: "base" | "quote"; mode: "deposit" | "withdraw" }>();
  const depth = useReadContracts({
    contracts: [false, true].map((isBuy) => ({
      address: dep!.orderBookLens, abi: orderBookLensAbi, functionName: "getDepth", args: [m.matchMaker, isBuy, 50n, 300n], chainId,
    })),
    query: live,
  });
  const asks = (depth.data?.[0]?.result ?? []) as readonly Level[];
  const bids = (depth.data?.[1]?.result ?? []) as readonly Level[];
  const { data: fills } = useFills("spot", m.matchMaker);
  const last = lastPrice(fills);
  const prev = fills && fills.length > 1 ? fills[fills.length - 2].price : undefined;
  const stats = change24h(fills);
  const bal = usePoolBalances([m.baseToken, m.quoteToken]);
  const baseBal = bal.get(m.baseToken.toLowerCase());
  const quoteBal = bal.get(m.quoteToken.toLowerCase());
  const d = priceDigits(toNum(last ?? 0n, 18));

  return (
    <div className="spot">
      <div className="market-bar panel">
        <MarketSelect markets={markets} current={m} onSelect={(x) => go(`trade/${x.matchMaker}`)} />
        <div className="stat">
          <span className={`big ${last && prev ? (last >= prev ? "up" : "down") : ""}`}>{fmtPrice(last)}</span>
        </div>
        <div className="stat">
          <span className="muted">24h change</span>
          <span className={stats ? (stats.pct >= 0 ? "up" : "down") : ""}>{stats ? `${fmtNum(stats.pct, 2)}%` : "-"}</span>
        </div>
        <div className="stat">
          <span className="muted">24h high</span>
          <span>{stats ? fmtNum(stats.high, d) : "-"}</span>
        </div>
        <div className="stat">
          <span className="muted">24h low</span>
          <span>{stats ? fmtNum(stats.low, d) : "-"}</span>
        </div>
        <div className="stat">
          <span className="muted">Fees maker / taker</span>
          <span>{fmtFee(m.makerFeeRate)} / {fmtFee(m.takerFeeRate)}</span>
        </div>
      </div>
      <div className="panel chart-panel">
        <Chart kind="spot" address={m.matchMaker} symbol={marketName(m)} baseDecimals={m.baseDecimals} />
      </div>
      <div className="panel book-panel">
        <div className="panel-title">Order book</div>
        <OrderBook asks={asks} bids={bids} baseDecimals={m.baseDecimals} baseSymbol={m.baseSymbol} quoteSymbol={m.quoteSymbol} last={last} lastUp={last && prev ? last >= prev : undefined} onPick={setPicked} />
      </div>
      <div className="panel trades-panel">
        <div className="panel-title">Recent trades</div>
        <RecentTrades fills={fills} baseDecimals={m.baseDecimals} baseSymbol={m.baseSymbol} />
      </div>
      <div className="panel form-panel">
        <SpotOrderForm market={m} asks={asks} bids={bids} pickedPrice={picked} baseBal={baseBal} quoteBal={quoteBal} onDeposit={(token) => setModal({ token, mode: "deposit" })} />
      </div>
      <SpotUserPanel market={m} fills={fills} baseBal={baseBal} quoteBal={quoteBal} onDeposit={(token, mode) => setModal({ token, mode })} />
      {modal && (
        <DepositModal
          token={
            modal.token === "base"
              ? { address: m.baseToken, pool: m.basePool, symbol: m.baseSymbol, decimals: m.baseDecimals }
              : { address: m.quoteToken, pool: m.quotePool, symbol: m.quoteSymbol, decimals: m.quoteDecimals }
          }
          mode={modal.mode}
          onClose={() => setModal(undefined)}
        />
      )}
    </div>
  );
}
