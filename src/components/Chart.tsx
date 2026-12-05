import { useEffect, useRef, useState } from "react";
import { CandlestickSeries, ColorType, createChart, HistogramSeries, type UTCTimestamp } from "lightweight-charts";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { useDex } from "../lib/dex";
import { fetchFills, toCandles, useFills, type FillKind } from "../lib/fills";
import { priceDigits } from "../lib/format";
import { palette, useTheme } from "../lib/theme";

type Props = { kind: FillKind; address: `0x${string}`; symbol: string; baseDecimals: number };

const TV_BASE = `${import.meta.env.BASE_URL}charting_library/`;
let tvLoad: Promise<boolean> | undefined;

/** Loads TradingView Advanced Charts from public/charting_library if it was installed (npm run tv:install). */
function loadTradingView(): Promise<boolean> {
  if (import.meta.env.VITE_DISABLE_TRADINGVIEW === "1") return Promise.resolve(false);
  tvLoad ??= new Promise((resolve) => {
    const w = window as unknown as { TradingView?: unknown };
    if (w.TradingView) return resolve(true);
    const s = document.createElement("script");
    s.src = `${TV_BASE}charting_library.standalone.js`;
    s.onload = () => resolve(!!w.TradingView);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
  return tvLoad;
}

export function Chart(props: Props) {
  const [tv, setTv] = useState<boolean | null>(null);
  useEffect(() => {
    loadTradingView().then(setTv);
  }, []);
  if (tv === null) return <div className="chart" />;
  return tv ? <TradingViewChart {...props} /> : <LightweightChart {...props} />;
}

const RES: Record<string, number> = { "1": 60, "5": 300, "15": 900, "30": 1800, "60": 3600, "240": 14400, "1D": 86400, D: 86400 };

function TradingViewChart({ kind, address, symbol, baseDecimals }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const { chainId, dep } = useDex();
  const client = usePublicClient({ chainId }) as PublicClient;
  const { theme } = useTheme();

  useEffect(() => {
    if (!ref.current || !client) return;
    const pal = palette[theme];
    const timers = new Map<string, ReturnType<typeof setInterval>>();
    const load = () => fetchFills(client, chainId, kind, address, dep?.startBlock);
    const datafeed = {
      onReady: (cb: (c: unknown) => void) =>
        setTimeout(() => cb({ supported_resolutions: Object.keys(RES).filter((r) => r !== "D"), supports_time: true, supports_marks: false })),
      searchSymbols: (_q: string, _e: string, _t: string, cb: (r: unknown[]) => void) => cb([]),
      resolveSymbol: async (_name: string, onResolve: (s: unknown) => void) => {
        const fills = await load().catch(() => []);
        const last = fills.length ? Number(fills[fills.length - 1].price) / 1e18 : 1;
        const pricescale = 10 ** priceDigits(last);
        setTimeout(() =>
          onResolve({
            name: symbol, ticker: symbol, description: symbol, type: "crypto", session: "24x7", timezone: "Etc/UTC",
            exchange: "DEX", listed_exchange: "DEX", format: "price", minmov: 1, pricescale,
            has_intraday: true, has_daily: true, supported_resolutions: Object.keys(RES).filter((r) => r !== "D"),
            volume_precision: 4, data_status: "streaming",
          }),
        );
      },
      getBars: async (
        _s: unknown, resolution: string, p: { from: number; to: number; firstDataRequest: boolean },
        onResult: (bars: unknown[], meta: { noData: boolean }) => void, onError: (e: string) => void,
      ) => {
        try {
          const fills = await load();
          const candles = toCandles(fills, RES[resolution] ?? 900, baseDecimals);
          const bars = candles.filter((c) => c.time >= p.from && c.time < p.to).map((c) => ({ ...c, time: c.time * 1000 }));
          const noData = bars.length === 0 && (!candles.length || candles[0].time >= p.to || candles[0].time < p.from);
          onResult(bars, { noData: bars.length === 0 && noData });
        } catch (e) {
          onError(String(e));
        }
      },
      subscribeBars: (_s: unknown, resolution: string, onTick: (bar: unknown) => void, uid: string) => {
        timers.set(
          uid,
          setInterval(async () => {
            const candles = toCandles(await load(), RES[resolution] ?? 900, baseDecimals);
            const c = candles[candles.length - 1];
            if (c) onTick({ ...c, time: c.time * 1000 });
          }, 4000),
        );
      },
      unsubscribeBars: (uid: string) => {
        clearInterval(timers.get(uid));
        timers.delete(uid);
      },
    };
    const TV = (window as unknown as { TradingView: { widget: new (o: unknown) => { remove(): void } } }).TradingView;
    const widget = new TV.widget({
      container: ref.current,
      library_path: TV_BASE,
      datafeed,
      symbol,
      interval: "15",
      theme,
      autosize: true,
      locale: "en",
      timezone: "Etc/UTC",
      disabled_features: ["header_symbol_search", "header_compare", "symbol_search_hot_key", "use_localstorage_for_settings", "popup_hints"],
      enabled_features: ["hide_left_toolbar_by_default"],
      overrides: {
        "paneProperties.background": pal.bg, "paneProperties.backgroundType": "solid",
        "mainSeriesProperties.candleStyle.upColor": pal.up, "mainSeriesProperties.candleStyle.downColor": pal.down,
        "mainSeriesProperties.candleStyle.borderUpColor": pal.up, "mainSeriesProperties.candleStyle.borderDownColor": pal.down,
        "mainSeriesProperties.candleStyle.wickUpColor": pal.up, "mainSeriesProperties.candleStyle.wickDownColor": pal.down,
      },
      loading_screen: { backgroundColor: pal.bg },
    });
    return () => {
      timers.forEach(clearInterval);
      widget.remove();
    };
  }, [client, chainId, kind, address, symbol, baseDecimals, dep?.startBlock, theme]);

  return <div className="chart" ref={ref} />;
}

const LW_RES = [
  ["1m", 60], ["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14400], ["1D", 86400],
] as const;

/** Open-source fallback (Lightweight Charts, Apache 2.0) when TradingView is not installed. */
function LightweightChart({ kind, address, baseDecimals }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [res, setRes] = useState(900);
  const { data: fills } = useFills(kind, address);
  const api = useRef<{ chart: ReturnType<typeof createChart>; candles: any; volume: any } | null>(null);
  const { theme } = useTheme();
  const pal = palette[theme];
  const [ready, setReady] = useState(0);

  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: pal.bg }, textColor: pal.text, attributionLogo: true },
      grid: { vertLines: { color: pal.grid }, horzLines: { color: pal.grid } },
      timeScale: { timeVisible: true, borderColor: pal.border },
      rightPriceScale: { borderColor: pal.border },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: pal.up, downColor: pal.down, borderVisible: false, wickUpColor: pal.up, wickDownColor: pal.down,
    });
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" } });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    api.current = { chart, candles, volume };
    setReady((n) => n + 1);
    return () => {
      chart.remove();
      api.current = null;
    };
  }, [pal]);

  useEffect(() => {
    if (!api.current || !fills) return;
    const cs = toCandles(fills, res, baseDecimals);
    const last = cs[cs.length - 1]?.close ?? 1;
    const d = priceDigits(last);
    api.current.candles.applyOptions({ priceFormat: { type: "price", precision: d, minMove: 1 / 10 ** d } });
    api.current.candles.setData(cs.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
    api.current.volume.setData(
      cs.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? `${pal.up}55` : `${pal.down}55` })),
    );
  }, [fills, res, baseDecimals, ready, pal]);

  return (
    <div className="chart-wrap">
      <div className="chart-toolbar">
        {LW_RES.map(([l, s]) => (
          <button key={s} className={res === s ? "active" : ""} onClick={() => setRes(s)}>
            {l}
          </button>
        ))}
      </div>
      <div className="chart" ref={ref} />
    </div>
  );
}
