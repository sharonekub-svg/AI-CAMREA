# Alfred — your AI broker copilot (Version B, human-in-the-loop)

A website where a user connects their broker, sets **permissions** for Alfred — a discreet AI agent
(e.g. "S&P 500 only", "deploy at most 50% of my account", "max 10% per position"),
and the AI **suggests** trades. **Nothing is bought or sold until the user clicks
"Approve".** The agent is non-discretionary by design.

## Why it's built this way (the legal part)

The moment an AI trades **other people's money at its own discretion**, you become an
**investment adviser / portfolio manager** and need a license (SEC RIA in the US, ISA
תיק-management license in Israel). A privacy policy or terms-of-service **cannot** waive
securities law. So this version is deliberately:

- **Non-discretionary** — the AI only proposes; the human approves every order.
- **Guardrail-enforced server-side** — limits are re-validated in `/api/execute`, never
  trusted from the browser (see `lib/guardrails.ts`).
- **Paper trading only** — runs on Alpaca's fake-money sandbox.
- **Not a price oracle** — the AI writes a *rationale*, it does not predict prices.

This keeps the prototype on the legal side of the line. Before doing this for real users
with real money, get a securities lawyer and the appropriate license/registration.

## Architecture

```
app/page.tsx              UI: connect, set permissions, review research, approve/reject
app/api/account           reads account + positions (Alpaca, or mock)
app/api/suggestions       returns SUGGESTIONS ONLY (never trades)
app/api/execute           places ONE order, only if approved AND guardrails pass
lib/guardrails.ts         single source of truth for the permission limits
lib/suggest.ts            transparent equal-weight screen, enriched with research
lib/research.ts           REAL analyst ratings + news (Finnhub) summarized w/ citations
lib/llm.ts                summarizer abstraction: Ollama (free) / Claude / deterministic
lib/alpaca.ts             broker client with a zero-key MOCK fallback
```

## Research-backed suggestions

Each suggestion comes with research the agent gathered **first**: analyst
recommendation trends, price targets, and recent company news — every claim
backed by a **clickable source**. The LLM only *summarizes* this real data; it is
never asked to recall or predict, so it cannot fabricate analysts or forecast
prices. You read the research and decide.

- **No `FINNHUB_API_KEY`** → clearly-labeled SAMPLE research (never fake claims).
- **`FINNHUB_API_KEY`** (free tier) → live analyst data + news with citations.
- **`OLLAMA_HOST`** → free local model writes the summary (great for dev; won't run
  on serverless). **`ANTHROPIC_API_KEY`** → Claude writes it (best for production).
  Neither set → a deterministic, rules-based summary from the raw numbers.

## Run it

```bash
npm install
cp .env.example .env      # optional — runs in MOCK mode with no keys
npm run dev               # http://localhost:3000
```

- **No keys** → MOCK mode: a fake $100k paper account so you can see the full flow.
- **Alpaca paper keys** → connects to your real paper account (still fake money).
- **ANTHROPIC_API_KEY** → adds an AI-written rationale per suggestion (optional).

## Next steps toward a real product

1. Swap the broker connect to **SnapTrade** so users link existing brokerages (Schwab,
   Robinhood, IBKR) via OAuth instead of pasting API keys.
2. Replace the S&P sample with live index constituents from a data provider.
3. Add a **backtest** so a strategy is evaluated before any approval.
4. Persist users/permissions/audit log (every suggestion + approval) — you will need the
   audit trail for compliance.
5. Talk to a securities lawyer before discretionary trading or managing third-party funds.
