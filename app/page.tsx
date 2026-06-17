"use client";

import { useEffect, useState } from "react";

interface ResearchSource {
  title: string;
  url: string;
  source?: string;
  publishedAt?: string;
}
interface AnalystConsensus {
  strongBuy: number;
  buy: number;
  hold: number;
  sell: number;
  strongSell: number;
  targetMean?: number;
  targetHigh?: number;
  targetLow?: number;
}
interface ResearchReport {
  symbol: string;
  consensus?: AnalystConsensus;
  sources: ResearchSource[];
  summary: string;
  mock: boolean;
}
interface Suggestion {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  estPrice: number;
  estCost: number;
  rationale: string;
  stopPrice?: number;
  research?: ResearchReport;
}
interface Account {
  equity: number;
  cash: number;
  deployed: number;
  mock: boolean;
}

/** Alfred's mark — a discreet sand bow-tie. */
function BowTie({ size = 24 }: { size?: number }) {
  const w = size;
  const h = Math.round((size * 3) / 4);
  return (
    <svg viewBox="0 0 32 24" width={w} height={h} fill="none">
      <path d="M15 12 L4 5 Q2 4 2 6 L2 18 Q2 20 4 19 L15 12Z" fill="#E3C4A9" />
      <path d="M17 12 L28 5 Q30 4 30 6 L30 18 Q30 20 28 19 L17 12Z" fill="#E3C4A9" />
      <rect x="13" y="9" width="6" height="6" rx="1.6" fill="#C9A079" />
    </svg>
  );
}

export default function Home() {
  const [account, setAccount] = useState<Account | null>(null);
  const [provider, setProvider] = useState<string>("mock");
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [allowedUniverse, setUniverse] = useState("SP500");
  const [maxAccountDeployPct, setDeploy] = useState(50);
  const [maxPositionPct, setPosition] = useState(10);
  const [stopLossPct, setStop] = useState(8);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [perms, setPerms] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ msg: string; ok: boolean } | null>(null);
  const [executed, setExecuted] = useState<Record<string, string>>({});

  async function loadAccount() {
    const res = await fetch("/api/account");
    const data = await res.json();
    setAccount(data.account);
    setProvider(data.provider);
  }
  async function loadAccounts() {
    const res = await fetch("/api/broker/accounts");
    const data = await res.json();
    setAccounts(data.accounts || []);
  }
  useEffect(() => {
    loadAccount();
    loadAccounts();
  }, []);

  async function connectBroker() {
    setStatus(null);
    const res = await fetch("/api/broker/connect", { method: "POST" });
    const data = await res.json();
    if (data.error) {
      setStatus({ msg: data.error, ok: false });
      return;
    }
    if (data.url && data.url.startsWith("http")) {
      window.open(data.url, "_blank");
      setStatus({ msg: "Opened the secure broker portal. Link your account, then reload.", ok: true });
    } else {
      setStatus({ msg: "Connected a demo brokerage account.", ok: true });
      await loadAccount();
      await loadAccounts();
    }
  }

  async function getSuggestions() {
    setLoading(true);
    setStatus(null);
    setSuggestions([]);
    try {
      const res = await fetch("/api/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowedUniverse, maxAccountDeployPct, maxPositionPct, stopLossPct }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setSuggestions(data.suggestions);
      setPerms(data.perms);
      if (!data.suggestions.length) {
        setStatus({ msg: "No suggestions fit your rules right now.", ok: false });
      }
    } catch (e: any) {
      setStatus({ msg: e.message, ok: false });
    } finally {
      setLoading(false);
    }
  }

  async function approve(s: Suggestion, key: string) {
    setStatus(null);
    const res = await fetch("/api/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved: true, suggestion: s, perms }),
    });
    const data = await res.json();
    if (data.error) {
      setStatus({ msg: data.error, ok: false });
      return;
    }
    setExecuted((prev) => ({ ...prev, [key]: data.order.status }));
    setStatus({ msg: `Order submitted for ${s.symbol}: ${data.order.status}`, ok: true });
    loadAccount();
  }

  function reject(key: string) {
    setSuggestions((prev) => prev.filter((_, i) => `${i}` !== key));
  }

  const money = (n: number | undefined) => (n == null ? "—" : `$${n.toLocaleString()}`);

  return (
    <>
      <div className="glow" />
      <div className="wrap">
        {/* brand header */}
        <div className="topbar">
          <div className="brand">
            <div className="mark">
              <BowTie size={24} />
            </div>
            <div>
              <div className="wordmark">Alfred</div>
              <div className="tagline">A discreet AI broker copilot</div>
            </div>
          </div>
          <button className="ghost" onClick={connectBroker}>
            {accounts.length ? "Reconnect broker" : "Connect broker"}
          </button>
        </div>

        {/* trust chip + hero */}
        <div className="trust-chip">🛡 Nothing trades without your approval</div>
        <h1 className="hero">
          He does the research. <span className="accent">You make the call.</span>
        </h1>
        <p className="sub">
          Alfred studies the market and proposes trades — each backed by real sources and sized to your
          rules. Nothing reaches your broker until you approve it.
        </p>

        {/* account */}
        <div className="card">
          <span className="card-label">YOUR ACCOUNT</span>
          <div className="kpi">
            <div>
              <span>Equity</span>
              <b>{money(account?.equity)}</b>
            </div>
            <div>
              <span>Cash</span>
              <b>{money(account?.cash)}</b>
            </div>
            <div>
              <span>Deployed</span>
              <b>{money(account?.deployed)}</b>
            </div>
            <div>
              <span>Linked via</span>
              <b className="prov">{provider}</b>
            </div>
          </div>
          <div style={{ marginTop: 16, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {accounts.map((a) => (
              <span className="tag" key={a.id}>
                🔗 {a.name}
              </span>
            ))}
            {!accounts.length && (
              <span style={{ color: "var(--muted)", fontSize: 13 }}>
                No brokerage linked — Alfred runs in demo mode. We never store your broker password.
              </span>
            )}
          </div>
        </div>

        {/* permissions */}
        <div className="card">
          <span className="card-label">ALFRED&apos;S PERMISSIONS · THE RULES HE MUST OBEY</span>
          <div className="row">
            <div>
              <label>Allowed universe</label>
              <select value={allowedUniverse} onChange={(e) => setUniverse(e.target.value)}>
                <option value="SP500">S&amp;P 500 only</option>
                <option value="ALL">All stocks</option>
              </select>
            </div>
            <div>
              <label>Max % of account to deploy</label>
              <input type="number" value={maxAccountDeployPct} onChange={(e) => setDeploy(+e.target.value)} />
            </div>
            <div>
              <label>Max % per position</label>
              <input type="number" value={maxPositionPct} onChange={(e) => setPosition(+e.target.value)} />
            </div>
            <div>
              <label>Stop-loss %</label>
              <input type="number" value={stopLossPct} onChange={(e) => setStop(+e.target.value)} />
            </div>
          </div>
          <p className="sub" style={{ fontSize: 13.5, margin: "14px 0 16px" }}>
            Alfred can deploy up to <b style={{ color: "var(--sand)" }}>{maxAccountDeployPct}%</b> of your
            account, at most <b style={{ color: "var(--sand)" }}>{maxPositionPct}%</b> in any one name
            {stopLossPct ? (
              <>
                , with a <b style={{ color: "var(--sand)" }}>{stopLossPct}%</b> stop-loss
              </>
            ) : null}
            .
          </p>
          <button onClick={getSuggestions} disabled={loading}>
            {loading ? "Researching…" : "Ask Alfred for suggestions"}
          </button>
          {loading && (
            <div style={{ marginTop: 14 }}>
              <span className="thinking">
                Researching the market
                <span className="dots">
                  <span />
                  <span />
                  <span />
                </span>
              </span>
            </div>
          )}
        </div>

        {status && <div className={`note`} style={{ borderColor: status.ok ? "rgba(143,180,150,0.3)" : "rgba(203,120,92,0.3)" }}>
          <p className={`status ${status.ok ? "ok" : "err"}`} style={{ margin: 0 }}>{status.msg}</p>
        </div>}

        {/* suggestions */}
        {suggestions.map((s, i) => {
          const key = `${i}`;
          const done = executed[key];
          const c = s.research?.consensus;
          const buy = c ? c.strongBuy + c.buy : 0;
          const hold = c ? c.hold : 0;
          const sell = c ? c.sell + c.strongSell : 0;
          const total = buy + hold + sell || 1;
          const pct = (n: number) => `${Math.round((n / total) * 100)}%`;
          return (
            <div className="suggestion" key={key}>
              <div className="head">
                <div className="sym-wrap">
                  <div className="disc">{s.symbol}</div>
                  <div>
                    <div className="name">{s.symbol}</div>
                    <div className="meta">
                      {s.side.toUpperCase()} · ${s.estPrice.toLocaleString()}
                    </div>
                  </div>
                </div>
                {done ? (
                  <div className="badge done">✓ APPROVED</div>
                ) : (
                  <div className="badge">PROPOSED {s.side.toUpperCase()}</div>
                )}
              </div>

              {/* figures */}
              <div className="figures">
                <div className="col">
                  <span>Quantity</span>
                  <b>{s.qty} sh</b>
                </div>
                <div className="div" />
                <div className="col">
                  <span>Est. cost</span>
                  <b>${s.estCost.toLocaleString()}</b>
                </div>
                {s.stopPrice ? (
                  <>
                    <div className="div" />
                    <div className="col">
                      <span>Stop near</span>
                      <b>${s.stopPrice}</b>
                    </div>
                  </>
                ) : null}
              </div>

              {/* why this size */}
              <div className="why">
                <span style={{ fontSize: 13 }}>🛡</span>
                <div>
                  <span className="label">Why this size · </span>
                  <span className="body">{s.rationale}</span>
                </div>
              </div>

              {/* research */}
              {s.research && (
                <div className="research">
                  <div className={`research-head${s.research.mock ? " sample" : ""}`}>
                    📊 RESEARCH · WITH SOURCES{s.research.mock ? " · SAMPLE DATA" : ""}
                  </div>

                  {c && (
                    <>
                      <div className="analyst-row">
                        <span className="k">Analyst ratings</span>
                        <span className="v">
                          {buy} buy · {hold} hold · {sell} sell
                        </span>
                      </div>
                      <div className="bar">
                        <div className="buy" style={{ width: pct(buy) }} />
                        <div className="hold" style={{ width: pct(hold) }} />
                        <div className="sell" style={{ width: pct(sell) }} />
                      </div>
                    </>
                  )}

                  {c?.targetMean ? (
                    <>
                      <div className="analyst-row">
                        <span className="k">Price target (12mo)</span>
                        <span className="v">
                          avg <b style={{ color: "var(--cream)" }}>${c.targetMean}</b>
                          {c.targetLow && c.targetHigh ? ` · $${c.targetLow}–$${c.targetHigh}` : ""}
                        </span>
                      </div>
                      <div className="pt-note">Targets are analyst estimates, not a prediction by Alfred.</div>
                    </>
                  ) : null}

                  {s.research.summary && (
                    <p style={{ fontSize: 12.5, color: "var(--text-4)", lineHeight: 1.5, margin: "0 0 12px" }}>
                      {s.research.summary}
                    </p>
                  )}

                  {s.research.sources.length > 0 && (
                    <>
                      <div className="sources-label">Recent sources</div>
                      <div className="sources">
                        {s.research.sources.map((src, j) => (
                          <a className="source" key={j} href={src.url} target="_blank" rel="noopener noreferrer">
                            {src.source ? <span className="src">{src.source}</span> : null}
                            <span className="t">{src.title}</span>
                            <span className="arr">↗</span>
                          </a>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* actions */}
              {done ? (
                <div className="done-line">✓ Order submitted to your broker ({done})</div>
              ) : (
                <div className="actions">
                  <button className="approve" onClick={() => approve(s, key)}>
                    ✓ Approve &amp; place order
                  </button>
                  <button className="reject" onClick={() => reject(key)}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {/* disclaimer */}
        <div className="note" style={{ marginTop: 26 }}>
          <span className="lbl">NOTE</span>
          <p>
            Alfred is a prototype for demonstration only. Nothing here is investment advice or a
            recommendation to buy or sell any security. Alfred surfaces third-party research and sources but
            does not predict prices or guarantee returns. Managing other people&apos;s money with discretion
            requires an investment-adviser license (SEC / ISA).
          </p>
        </div>

        <div className="foot">
          <BowTie size={15} /> Alfred · A discreet AI broker copilot · Prototype
        </div>
      </div>
    </>
  );
}
