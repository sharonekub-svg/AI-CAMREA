import Anthropic from "@anthropic-ai/sdk";

// Single abstraction over "the brain" that writes summaries. Swap providers with
// one env var; the trading logic never depends on which model is used.
//
//   OLLAMA  -> free, local model (set OLLAMA_HOST and optionally OLLAMA_MODEL).
//   CLAUDE  -> Anthropic API (set ANTHROPIC_API_KEY). Best for production.
//   NONE    -> no LLM; callers fall back to a deterministic, rules-based string.
//
// CRITICAL: A local model has no internet and a stale knowledge cutoff. It must
// ONLY rephrase data we pass in — never be asked to recall facts. That is why
// research.ts gathers real data first and this layer only summarizes it.

export type LlmProvider = "ollama" | "claude" | "none";

const OLLAMA_HOST = process.env.OLLAMA_HOST; // e.g. http://localhost:11434
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "llama3.2";

export function activeLlm(): LlmProvider {
  if (OLLAMA_HOST) return "ollama";
  if (process.env.ANTHROPIC_API_KEY) return "claude";
  return "none";
}

// Returns the model's text, or null if no LLM is configured or the call fails.
// Callers MUST handle null with a deterministic fallback — the app never blocks
// on an LLM being available.
export async function summarize(system: string, user: string): Promise<string | null> {
  const provider = activeLlm();
  try {
    if (provider === "ollama") return await ollamaChat(system, user);
    if (provider === "claude") return await claudeChat(system, user);
    return null;
  } catch {
    return null;
  }
}

async function ollamaChat(system: string, user: string): Promise<string | null> {
  const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: false,
      options: { temperature: 0.2 },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) return null;
  const json = await res.json();
  const text = json?.message?.content;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

async function claudeChat(system: string, user: string): Promise<string | null> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const msg = await client.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 600,
    system,
    messages: [{ role: "user", content: user }],
  });
  const text = msg.content.find((c) => c.type === "text");
  return text && text.type === "text" ? text.text.trim() : null;
}
