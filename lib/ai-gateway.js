// ============================================================
// lib/ai-gateway.js — Neon AI Gateway client.
//
// The gateway is an OpenAI-compatible endpoint scoped to the linked
// Neon branch (see .agents/skills/neon-ai-gateway/SKILL.md). Neon
// injects two vars (pulled into .env.local by `neon deploy`):
//
//   NEON_AI_GATEWAY_BASE_URL — bare branch gateway host (no path)
//   NEON_AI_GATEWAY_TOKEN    — bearer token (nt_live_...)
//
// We call the unified chat-completions dialect: ${BASE_URL}/v1/chat/completions
// with catalog model IDs (e.g. gpt-5-mini, claude-haiku-4-5).
// ============================================================
const DEFAULT_MODEL = 'gpt-5-mini';

function isConfigured() {
  return Boolean(process.env.NEON_AI_GATEWAY_BASE_URL && process.env.NEON_AI_GATEWAY_TOKEN);
}

async function chatComplete({ messages, model = DEFAULT_MODEL, maxTokens = 400 }) {
  if (!isConfigured()) {
    const err = new Error('AI gateway is not configured');
    err.code = 'ai_not_configured';
    throw err;
  }

  const res = await fetch(`${process.env.NEON_AI_GATEWAY_BASE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.NEON_AI_GATEWAY_TOKEN}`,
    },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`AI gateway returned ${res.status}`);
    err.code = 'ai_gateway_error';
    err.detail = detail.slice(0, 300);
    throw err;
  }

  const data = await res.json();
  return (data.choices?.[0]?.message?.content || '').trim();
}

module.exports = { chatComplete, isConfigured, DEFAULT_MODEL };
