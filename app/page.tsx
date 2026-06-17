"use client";

import { useEffect, useState } from "react";

interface Suggestion {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  estPrice: number;
  estCost: number;
  rationale: string;
  stopPrice?: number;
}
interface Account {
  equity: number;
  cash: number;
  deployed: number;
  mock: boolean;
}

export default function Home() {
  const [account, setAccount] = useState<Account | null>(null);
  const [connected, setConnected] = useState(false);
  const [provider, setProvider] = useState<string>("mock");
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [allowedUniverse, setUniverse] = useState("SP500");
  const [maxAccountDeployPct, setDeploy] = useState(50);
  const [maxPositionPct, setPosition] = useState(10);
  const [stopLossPct, setStop] = useState(8);
  const [strategyText, setStrategyText] = useState("");
  const [filters, setFilters] = useState<any>({});
  const [interpretation, setInterpretation] = useState<string>("");
  const [parsing, setParsing] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [perms, setPerms] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ msg: string; ok: boolean } | null>(null);
  const [executed, setExecuted] = useState<Record<string, string>>({});

  async function loadAccount() {
    const res = await fetch("/api/account");
    const data = await res.json();
    setAccount(data.account);
    setConnected(data.connected);
    setProvider(data.provider);
  }
  async function loadAccounts() {
    const res = await fetch("/api/broker/accounts");
    const data = await res.json();
    setAccounts(data.accounts || []);
  }
  useEffect(() => { loadAccount(); loadAccounts(); }, []);

  async function connectBroker() {
    setStatus(null);
    const res = await fetch("/api/broker/connect", { method: "POST" });
    const data = await res.json();
    if (data.error) { setStatus({ msg: data.error, ok: false }); return; }
    // Real SnapTrade returns an external portal URL; mock returns a local URL.
    if (data.url && data.url.startsWith("http")) {
      window.open(data.url, "_blank");
      setStatus({ msg: "Opened the broker connection portal. Link your account, then reload.", ok: true });
    } else {
      setStatus({ msg: "Connected a mock brokerage account.", ok: true });
      await loadAccount();
      await loadAccounts();
    }
  }

  async function interpretStrategy() {
    if (!strategyText.trim()) return;
    setParsing(true);
    setInterpretation("");
    try {
      const res = await fetch("/api/parse-strategy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: strategyText }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      // The AI fills the agent's permissions from your words.
      setUniverse(data.permissions.allowedUniverse);
      setDeploy(data.permissions.maxAccountDeployPct);
      setPosition(data.permissions.maxPositionPct);
      if (data.permissions.stopLossPct != null) setStop(data.permissions.stopLossPct);
      setFilters(data.filters || {});
      setInterpretation(data.interpretation);
    } catch (e: any) {
      setStatus({ msg: e.message, ok: false });
    } finally {
      setParsing(false);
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
        body: JSON.stringify({ allowedUniverse, maxAccountDeployPct, maxPositionPct, stopLossPct, filters }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setSuggestions(data.suggestions);
      setPerms(data.perms);
      if (!data.suggestions.length) {
        setStatus({ msg: "No suggestions fit your guardrails right now.", ok: false });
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
    setStatus({ msg: `Order placed for ${s.symbol}: ${data.order.status}`, ok: true });
    loadAccount();
  }

  function reject(key: string) {
    setSuggestions((prev) => prev.filter((_, i) => `${i}` !== key));
  }

  return (
    <div className="wrap">
      <h1>AI Broker Copilot</h1>
      <p className="sub">The AI suggests trades within your rules. Nothing is bought or sold until you approve it.</p>

      <div className="banner">
        ⚠️ <b>Prototype / not investment advice.</b> Connect your brokerage via <b>SnapTrade</b>, or use
        Alpaca <b>paper trading</b>{account?.mock ? " — currently in MOCK mode (no real broker linked)." : "."} This
        tool is non-discretionary: it never trades on its own. Managing other people&apos;s money with discretion
        requires an investment-adviser license (SEC / ISA). Keep this to your own account until licensed.
      </div>

      <div className="card">
        <div className="kpi">
          <div><span>Equity</span><b>${account ? account.equity.toLocaleString() : "—"}</b></div>
          <div><span>Cash</span><b>${account ? account.cash.toLocaleString() : "—"}</b></div>
          <div><span>Deployed</span><b>${account ? account.deployed.toLocaleString() : "—"}</b></div>
          <div><span>Provider</span><b style={{ textTransform: "capitalize" }}>{provider}</b></div>
        </div>
        <div style={{ marginTop: 16, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="ghost" onClick={connectBroker}>
            {accounts.length ? "Reconnect broker" : "Connect broker (SnapTrade)"}
          </button>
          {accounts.map((a) => (
            <span className="tag" key={a.id}>🔗 {a.name}</span>
          ))}
          {!accounts.length && <span style={{ color: "var(--muted)", fontSize: 13 }}>No brokerage linked yet</span>}
        </div>
      </div>

      <div className="card">
        <label style={{ fontSize: 15, color: "var(--text)", marginBottom: 14 }}>
          Describe your strategy in your own words
        </label>
        <textarea
          value={strategyText}
          onChange={(e) => setStrategyText(e.target.value)}
          rows={3}
          placeholder='e.g. "Tech stocks with strong momentum, max 5% per position, 10% stop-loss" / "מניות טכנולוגיה שיכולות להתפוצץ, מקסימום 5% למניה"'
          style={{
            width: "100%", padding: "10px 12px", borderRadius: 8, resize: "vertical",
            border: "1px solid var(--border)", background: "#0e1422", color: "var(--text)",
            fontSize: 14, fontFamily: "inherit",
          }}
        />
        <div style={{ marginTop: 12 }}>
          <button onClick={interpretStrategy} disabled={parsing || !strategyText.trim()}>
            {parsing ? "Interpreting…" : "Interpret → set permissions"}
          </button>
        </div>
        {interpretation && (
          <div style={{ marginTop: 12, fontSize: 13, color: "var(--muted)", lineHeight: 1.55,
            background: "#0e1422", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 12px" }}>
            🧠 {interpretation}
          </div>
        )}
      </div>

      <div className="card">
        <label style={{ fontSize: 15, color: "var(--text)", marginBottom: 14 }}>
          Agent permissions {interpretation && <span className="tag">filled from your text</span>}
        </label>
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
        <div style={{ marginTop: 16 }}>
          <button onClick={getSuggestions} disabled={loading}>
            {loading ? "Analyzing…" : "Generate AI suggestions"}
          </button>
        </div>
      </div>

      {status && <div className={`card status ${status.ok ? "ok" : "err"}`}>{status.msg}</div>}

      {suggestions.map((s, i) => {
        const key = `${i}`;
        const done = executed[key];
        return (
          <div className="suggestion" key={key}>
            <div className="head">
              <span className="sym">{s.side.toUpperCase()} {s.qty} {s.symbol}</span>
              <span className="tag">~${s.estCost.toLocaleString()} @ ${s.estPrice}</span>
            </div>
            <p className="rationale">
              {s.rationale}
              {s.stopPrice ? ` · stop ~$${s.stopPrice}` : ""}
            </p>
            {done ? (
              <div className="status ok">✓ Approved &amp; submitted ({done})</div>
            ) : (
              <div className="actions">
                <button className="approve" onClick={() => approve(s, key)}>Approve &amp; place order</button>
                <button className="reject" onClick={() => reject(key)}>Reject</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
