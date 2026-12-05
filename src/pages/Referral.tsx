import { useQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { getAbiItem, hexToString, zeroAddress, type PublicClient } from "viem";
import { usePublicClient, useReadContract, useReadContracts } from "wagmi";
import { poolAbi, referralAbi } from "../abi";
import { LOG_CHUNK, LOG_LOOKBACK } from "../config/chains";
import { useMarkets } from "../hooks/useMarkets";
import { live, useDex } from "../lib/dex";
import { fmtAmount, fmtNum, shortAddr } from "../lib/format";
import { codeToBytes32, isValidCode, pendingRef, referralLink } from "../lib/referral";
import { useTx } from "../lib/tx";

async function scan<T>(client: PublicClient, fn: (from: bigint, to: bigint) => Promise<T[]>, startBlock?: number) {
  const latest = await client.getBlockNumber();
  const start = startBlock !== undefined ? BigInt(startBlock) : latest > LOG_LOOKBACK ? latest - LOG_LOOKBACK : 0n;
  const out: T[] = [];
  for (let a = start; a <= latest; a += LOG_CHUNK) out.push(...(await fn(a, a + LOG_CHUNK - 1n > latest ? latest : a + LOG_CHUNK - 1n)));
  return out;
}

export function Referral() {
  const { dep, account, chainId } = useDex();
  const { tokens } = useMarkets();
  const client = usePublicClient({ chainId }) as PublicClient;
  const { send } = useTx();
  const [newCode, setNewCode] = useState("");
  const [bindCode, setBindCode] = useState(pendingRef() ?? "");
  const r = dep?.referral;

  const reads = useReadContracts({
    contracts: [
      { address: r, abi: referralAbi, functionName: "referrerOf", args: [account!], chainId },
      { address: r, abi: referralAbi, functionName: "referralCount", args: [account!], chainId },
      { address: r, abi: referralAbi, functionName: "tierOf", args: [account!], chainId },
    ],
    query: { enabled: !!r && !!account, ...live },
  });
  const referrer = reads.data?.[0]?.result as `0x${string}` | undefined;
  const count = reads.data?.[1]?.result as bigint | undefined;
  const tierId = reads.data?.[2]?.result as bigint | undefined;
  const { data: tier } = useReadContract({
    address: r, abi: referralAbi, functionName: "tiers", args: [tierId ?? 0n], chainId, query: { enabled: !!r },
  });

  // My codes and my earnings come from events.
  const codes = useQuery({
    queryKey: ["myCodes", chainId, account],
    enabled: !!r && !!account && !!client,
    refetchInterval: 15000,
    queryFn: async () => {
      const ev = getAbiItem({ abi: referralAbi, name: "CodeRegistered" });
      const logs = await scan(client, (fromBlock, toBlock) => client.getLogs({ address: r, event: ev, args: { owner: account }, fromBlock, toBlock }), dep?.startBlock);
      return logs.map((l) => hexToString(l.args.code!, { size: 32 }));
    },
  });
  const tokenList = [...tokens.values()];
  const earnings = useQuery({
    queryKey: ["refEarnings", chainId, account, tokenList.length],
    enabled: !!account && !!client && tokenList.length > 0,
    refetchInterval: 15000,
    queryFn: async () => {
      const ev = getAbiItem({ abi: poolAbi, name: "ReferralReward" });
      const logs = await scan(
        client,
        (fromBlock, toBlock) => client.getLogs({ address: tokenList.map((t) => t.pool), event: ev, args: { referrer: account }, fromBlock, toBlock }),
        dep?.startBlock,
      );
      const sum = new Map<string, bigint>();
      for (const l of logs) sum.set(l.address.toLowerCase(), (sum.get(l.address.toLowerCase()) ?? 0n) + l.args.amount!);
      return sum;
    },
  });

  if (!r) return <div className="empty page">The referral program is not deployed on this network.</div>;
  const share = tier ? Number(tier[0]) / 100 : undefined;
  const rebate = tier ? Number(tier[1]) / 100 : undefined;

  return (
    <div className="page narrow">
      <h2>Referral</h2>
      <p className="muted">
        Share your code. Traders who use it get {rebate !== undefined ? `${fmtNum(rebate, 2)}%` : "a part"} of every trading fee waived, and
        you receive {share !== undefined ? `${fmtNum(share, 2)}%` : "a share"} of the rest, credited straight to your pool balance in
        the token the fee was paid in. A trader binds to one referrer, once and permanently.
      </p>
      {!account ? (
        <div className="empty">Connect a wallet to manage referrals.</div>
      ) : (
        <div className="grid2">
          <div className="panel pad">
            <h3>Your codes</h3>
            {(codes.data ?? []).map((c) => (
              <div key={c} className="code-row">
                <strong>{c}</strong>
                <input readOnly value={referralLink(c)} onFocus={(e) => e.target.select()} />
                <button onClick={() => navigator.clipboard.writeText(referralLink(c))}>Copy link</button>
              </div>
            ))}
            {!codes.data?.length && <p className="muted">You have no code yet.</p>}
            <div className="input-row">
              <input placeholder="New code, e.g. ALICE" value={newCode} onChange={(e) => setNewCode(e.target.value)} />
              <button
                className="primary"
                disabled={!isValidCode(newCode)}
                onClick={async () => {
                  if (await send(`Register code ${newCode}`, { address: r, abi: referralAbi, functionName: "registerCode", args: [codeToBytes32(newCode)] })) setNewCode("");
                }}
              >
                Register
              </button>
            </div>
            <div className="kv spaced">
              <span>Traders referred</span>
              <span>{count !== undefined ? String(count) : "-"}</span>
              <span>Your tier</span>
              <span>{tierId !== undefined ? `#${tierId} (share ${fmtNum(share ?? 0, 2)}%, rebate ${fmtNum(rebate ?? 0, 2)}%)` : "-"}</span>
            </div>
            <h4>Earned (scanned range)</h4>
            <div className="kv">
              {tokenList.filter((t) => earnings.data?.get(t.pool.toLowerCase())).map((t) => (
                <Fragment key={t.address}>
                  <span>{t.symbol}</span>
                  <span className="up">{fmtAmount(earnings.data?.get(t.pool.toLowerCase()), t.decimals, 6)}</span>
                </Fragment>
              ))}
              {!tokenList.some((t) => earnings.data?.get(t.pool.toLowerCase())) && <span className="muted">Nothing yet</span>}
            </div>
          </div>
          <div className="panel pad">
            <h3>Your referrer</h3>
            {referrer && referrer !== zeroAddress ? (
              <p>
                You were referred by <span className="mono">{shortAddr(referrer)}</span>. Your trading fees carry the rebate.
              </p>
            ) : (
              <>
                <p className="muted">Enter a code to get the trading fee rebate. You can also bind it with your first deposit.</p>
                <div className="input-row">
                  <input placeholder="Referral code" value={bindCode} onChange={(e) => setBindCode(e.target.value)} />
                  <button
                    className="primary"
                    disabled={!isValidCode(bindCode)}
                    onClick={() => send(`Use code ${bindCode}`, { address: r, abi: referralAbi, functionName: "setReferrer", args: [codeToBytes32(bindCode)] })}
                  >
                    Apply
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
