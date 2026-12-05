import { useState } from "react";
import { erc20Abi, zeroAddress } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { factoryAbi, warrantFactoryAbi } from "../abi";
import { AmountInput } from "../components/AmountInput";
import { DepositModal } from "../components/DepositModal";
import { usePoolBalances, useWalletBalances } from "../hooks/useBalances";
import { useMarkets } from "../hooks/useMarkets";
import { live, useDex } from "../lib/dex";
import { fmtAmount, fmtDate, fmtNum, fmtPrice, parsePrice, safeParse, toNum } from "../lib/format";
import { go } from "../lib/route";
import { useTx } from "../lib/tx";

type Series = {
  underlying: `0x${string}`; quote: `0x${string}`; isCall: boolean; expiry: bigint; strike: bigint; multiplier: bigint;
  token: `0x${string}`; collateral: `0x${string}`; collateralPerWarrant: bigint; totalWritten: bigint; settlementPrice: bigint; payoutPerWarrant: bigint;
};
type Meta = { symbol: string; decimals: number };
const W = 18; // warrant tokens have 18 decimals

export function Warrants() {
  const { dep, chainId } = useDex();
  const wf = dep?.warrantFactory;
  const { tokens } = useMarkets();
  const { data: count } = useReadContract({ address: wf, abi: warrantFactoryAbi, functionName: "seriesCount", chainId, query: { enabled: !!wf, ...live } });
  const n = Number(count ?? 0n);
  const sq = useReadContracts({
    contracts: Array.from({ length: n }, (_, i) => ({ address: wf, abi: warrantFactoryAbi, functionName: "getSeries", args: [BigInt(i)], chainId })),
    query: { enabled: n > 0, ...live },
  });
  const series = (sq.data ?? []).map((r) => r.result as Series | undefined);
  const syms = useReadContracts({
    contracts: series.map((s) => ({ address: s?.token, abi: erc20Abi, functionName: "symbol", chainId })),
    query: { enabled: series.length > 0 && series.every(Boolean) },
  });
  const [sel, setSel] = useState<number>();
  const [create, setCreate] = useState(false);
  const meta = (a?: string): Meta => {
    const t = a ? tokens.get(a.toLowerCase()) : undefined;
    return t ? { symbol: t.symbol, decimals: t.decimals } : { symbol: "?", decimals: 18 };
  };
  const now = Date.now() / 1000;

  if (!wf) return <div className="empty page">Derivative warrants are not deployed on this network.</div>;
  return (
    <div className="page">
      <div className="row-between">
        <h2>Derivative warrants</h2>
        <button onClick={() => setCreate(!create)}>{create ? "Close" : "New series"}</button>
      </div>
      <p className="muted">
        Fully collateralised, cash-settled European calls and puts. Each series is a token that trades on the spot order book. At
        expiry the price is the 30 minute average of our own spot market; holders exercise for the intrinsic value and writers
        claim back the rest of their collateral.
      </p>
      {create && <CreateSeries wf={wf} onDone={() => setCreate(false)} />}
      <div className="panel">
        <table>
          <thead>
            <tr><th>Series</th><th>Type</th><th>Strike</th><th>Covers</th><th>Expiry</th><th>Outstanding</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {series.map((s, i) => {
              if (!s) return null;
              const u = meta(s.underlying);
              const q = meta(s.quote);
              const settled = s.settlementPrice > 0n;
              const expired = Number(s.expiry) <= now;
              return (
                <tr key={i} className={sel === i ? "selected" : ""} onClick={() => setSel(i)}>
                  <td><strong>{(syms.data?.[i]?.result as string) ?? `#${i}`}</strong></td>
                  <td className={s.isCall ? "up" : "down"}>{s.isCall ? "Call" : "Put"}</td>
                  <td>{fmtPrice(s.strike)} {q.symbol}</td>
                  <td>{fmtAmount(s.multiplier, u.decimals, 8)} {u.symbol}</td>
                  <td>{fmtDate(Number(s.expiry))}</td>
                  <td>{fmtAmount(s.totalWritten, W, 2)}</td>
                  <td>{settled ? `Settled @ ${fmtPrice(s.settlementPrice)}` : expired ? <span className="warn">Expired, not settled</span> : "Active"}</td>
                  <td><button className="link">Details</button></td>
                </tr>
              );
            })}
            {!n && <tr><td colSpan={8} className="empty">No series yet</td></tr>}
          </tbody>
        </table>
      </div>
      {sel !== undefined && series[sel] && (
        <SeriesPanel key={sel} id={sel} s={series[sel]!} symbol={(syms.data?.[sel]?.result as string) ?? `#${sel}`} u={meta(series[sel]!.underlying)} q={meta(series[sel]!.quote)} />
      )}
    </div>
  );
}

function SeriesPanel({ id, s, symbol, u, q }: { id: number; s: Series; symbol: string; u: Meta; q: Meta }) {
  const { dep, account, chainId } = useDex();
  const wf = dep!.warrantFactory!;
  const { send, ensureAllowance } = useTx();
  const [amount, setAmount] = useState("");
  const [atPrice, setAtPrice] = useState("");
  const [modal, setModal] = useState<"deposit" | "withdraw">();
  const a = safeParse(amount, W);
  const settled = s.settlementPrice > 0n;
  const expired = Number(s.expiry) <= Date.now() / 1000;
  const c = s.isCall ? u : q;
  const wallet = useWalletBalances([s.token]).get(s.token.toLowerCase());
  const pool = usePoolBalances([s.token]).get(s.token.toLowerCase());
  const reads = useReadContracts({
    contracts: [
      { address: wf, abi: warrantFactoryAbi, functionName: "writtenBy", args: [BigInt(id), account ?? zeroAddress], chainId },
      { address: dep!.factory, abi: factoryAbi, functionName: "getMatchMaker", args: [s.token, s.quote], chainId },
      { address: dep!.factory, abi: factoryAbi, functionName: "getPool", args: [s.token], chainId },
    ],
    query: live,
  });
  const written = reads.data?.[0]?.result as bigint | undefined;
  const mm = reads.data?.[1]?.result as `0x${string}` | undefined;
  const tokenPool = reads.data?.[2]?.result as `0x${string}` | undefined;
  const p = parsePrice(atPrice);
  const { data: preview } = useReadContract({
    address: wf, abi: warrantFactoryAbi, functionName: "previewPayout", args: [BigInt(id), p ?? 0n, 10n ** 18n], chainId, query: { enabled: !!p },
  });
  const collateralNeeded = a ? (a * s.collateralPerWarrant + 10n ** 18n - 1n) / 10n ** 18n : undefined;

  return (
    <div className="panel pad">
      <div className="row-between">
        <h3>{symbol}</h3>
        {mm && mm !== zeroAddress && <button className="primary" onClick={() => go(`trade/${mm}`)}>Trade on spot</button>}
      </div>
      <div className="grid2">
        <div className="kv">
          <span>Underlying</span><span>{u.symbol}</span>
          <span>Type</span><span>{s.isCall ? "Call" : "Put"} (European, cash settled)</span>
          <span>Strike</span><span>{fmtPrice(s.strike)} {q.symbol}</span>
          <span>One warrant covers</span><span>{fmtAmount(s.multiplier, u.decimals, 8)} {u.symbol}</span>
          <span>Collateral per warrant</span><span>{fmtAmount(s.collateralPerWarrant, c.decimals, 8)} {c.symbol}</span>
          <span>Expiry</span><span>{fmtDate(Number(s.expiry))}</span>
          {settled && (<><span>Settlement price</span><span>{fmtPrice(s.settlementPrice)}</span>
            <span>Payout per warrant</span><span>{fmtAmount(s.payoutPerWarrant, c.decimals, 8)} {c.symbol}</span></>)}
        </div>
        <div className="kv">
          <span>In wallet</span><span>{fmtAmount(wallet, W, 4)}</span>
          <span>In DEX pool</span><span>{fmtAmount(pool?.available, W, 4)} (+{fmtAmount(pool?.locked, W, 4)} in orders)</span>
          <span>Written by you</span><span>{fmtAmount(written, W, 4)}</span>
          <span>Payout at price</span>
          <span className="input-row">
            <input placeholder={`${u.symbol} price`} value={atPrice} onChange={(e) => setAtPrice(e.target.value)} />
            {preview !== undefined && p ? <span>{fmtAmount(preview as bigint, c.decimals, 8)} {c.symbol} / warrant ({fmtNum(toNum(preview as bigint, c.decimals) * (s.isCall ? toNum(p, 18) : 1), 2)} {q.symbol})</span> : null}
          </span>
        </div>
      </div>
      <AmountInput label="Warrants" value={amount} onChange={setAmount} decimals={W} />
      <div className="actions wrap">
        {!expired && (
          <button
            disabled={!account || !a}
            onClick={async () => {
              if (!a || !collateralNeeded) return;
              if (!(await ensureAllowance(s.collateral, wf, collateralNeeded, c.symbol))) return;
              await send(`Write ${amount} ${symbol}`, { address: wf, abi: warrantFactoryAbi, functionName: "mint", args: [BigInt(id), a] });
            }}
          >
            Write (lock {collateralNeeded ? fmtAmount(collateralNeeded, c.decimals, 6) : "-"} {c.symbol})
          </button>
        )}
        {!expired && (
          <button disabled={!account || !a || !written} title="Burns warrants from your wallet; withdraw them from the pool first"
            onClick={() => send(`Burn ${amount} ${symbol}`, { address: wf, abi: warrantFactoryAbi, functionName: "burn", args: [BigInt(id), a!] })}>
            Burn and unlock
          </button>
        )}
        {expired && !settled && (
          <button disabled={!account} onClick={() => send(`Settle ${symbol}`, { address: wf, abi: warrantFactoryAbi, functionName: "settle", args: [BigInt(id)] })}>
            Settle
          </button>
        )}
        {settled && (
          <button disabled={!account || !a} title="Burns warrants from your wallet; withdraw them from the pool first"
            onClick={() => send(`Exercise ${amount} ${symbol}`, { address: wf, abi: warrantFactoryAbi, functionName: "exercise", args: [BigInt(id), a!] })}>
            Exercise
          </button>
        )}
        {settled && !!written && (
          <button onClick={() => send(`Claim collateral ${symbol}`, { address: wf, abi: warrantFactoryAbi, functionName: "claimCollateral", args: [BigInt(id)] })}>
            Claim collateral
          </button>
        )}
        <button disabled={!account || !tokenPool} onClick={() => setModal("withdraw")}>Pool → wallet</button>
        <button disabled={!account || !tokenPool} onClick={() => setModal("deposit")}>Wallet → pool</button>
      </div>
      <p className="note muted">
        Written warrants land in your DEX pool balance, ready to sell. Burning and exercising take warrants from your wallet, so move
        them out of the pool first.
      </p>
      {modal && tokenPool && <DepositModal token={{ address: s.token, pool: tokenPool, symbol, decimals: W }} mode={modal} onClose={() => setModal(undefined)} />}
    </div>
  );
}

function CreateSeries({ wf, onDone }: { wf: `0x${string}`; onDone: () => void }) {
  const { tokens } = useMarkets();
  const list = [...tokens.values()].filter((t) => !t.symbol.startsWith("DW-"));
  const [underlying, setU] = useState<string>(list[1]?.address ?? "");
  const [quote, setQ] = useState<string>(list[0]?.address ?? "");
  const [isCall, setCall] = useState(true);
  const [strike, setStrike] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cover, setCover] = useState("0.01");
  const { send } = useTx();
  const u = tokens.get(underlying.toLowerCase());
  const k = parsePrice(strike);
  const mult = u ? safeParse(cover, u.decimals) : undefined;
  const exp = expiry ? Math.floor(new Date(expiry).getTime() / 1000) : 0;
  return (
    <div className="panel pad">
      <h3>New series</h3>
      <div className="form-grid">
        <label className="field"><span className="field-label">Underlying</span>
          <select value={underlying} onChange={(e) => setU(e.target.value)}>{list.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select>
        </label>
        <label className="field"><span className="field-label">Quote</span>
          <select value={quote} onChange={(e) => setQ(e.target.value)}>{list.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select>
        </label>
        <label className="field"><span className="field-label">Type</span>
          <select value={isCall ? "c" : "p"} onChange={(e) => setCall(e.target.value === "c")}><option value="c">Call</option><option value="p">Put</option></select>
        </label>
        <AmountInput label="Strike (quote per whole underlying)" value={strike} onChange={setStrike} />
        <AmountInput label={`One warrant covers (${u?.symbol ?? "underlying"})`} value={cover} onChange={setCover} />
        <label className="field"><span className="field-label">Expiry</span>
          <input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </label>
      </div>
      <button
        className="primary"
        disabled={!k || !mult || exp <= Date.now() / 1000 || underlying === quote}
        onClick={async () => {
          if (await send("Create warrant series", { address: wf, abi: warrantFactoryAbi, functionName: "createSeries", args: [underlying, quote, isCall, k, BigInt(exp), mult] })) onDone();
        }}
      >
        Create series
      </button>
      <p className="note muted">The underlying needs a working spot price feed. The series is listed on the DEX with a market against the quote token.</p>
    </div>
  );
}
