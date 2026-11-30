// ============================================================
// lib/ai-gateway.js — Neon AI Gateway client.
//
// The gateway is an OpenAI-compatible endpoint scoped to the linked
// Neon branch (see .agents/skills/neon-ai-gateway/SKILL.md). Neon
// injects two vars (pulled into .env.local by `neon link` / `neon deploy`):
//
//   NEON_AI_GATEWAY_BASE_URL — bare branch gateway host (no path)
//   NEON_AI_GATEWAY_TOKEN    — bearer token (nt_live_...)
//
// We call the unified dialect: ${BASE_URL}/v1/chat/completions with
// catalog model IDs (e.g. gpt-5-mini, claude-haiku-4-5), and
// ${BASE_URL}/v1/models for the live, branch-scoped catalog. Set
// AI_MODEL to switch models without a code change.
// ============================================================
const { env } = require('./env');

const DEFAULT_MODEL = 'gpt-5-mini';
const COMPLETION_TIMEOUT_MS = 30000;
const CATALOG_TIMEOUT_MS = 15000;

function isConfigured() {
  return Boolean(env('NEON_AI_GATEWAY_BASE_URL') && env('NEON_AI_GATEWAY_TOKEN'));
}

function defaultModel() {
  return env('AI_MODEL') || DEFAULT_MODEL;
}

// Chat-completions content is normally a string; some catalog models return
// a list of parts (reasoning + text). Keep only the visible text.
function extractText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(part => part && typeof part.text === 'string' && (part.type === 'text' || part.type === 'output_text'))
    .map(part => part.text)
    .join('');
}

function gatewayError(message, extra = {}) {
  const err = new Error(message);
  err.code = 'ai_gateway_error';
  return Object.assign(err, extra);
}

// One authenticated call to the gateway. Every failure — not configured,
// network, timeout, non-2xx — is thrown as an Error with a `code`.
async function request(path, { method = 'GET', body, timeoutMs }) {
  if (!isConfigured()) {
    const err = new Error('AI gateway is not configured');
    err.code = 'ai_not_configured';
    throw err;
  }

  const base = env('NEON_AI_GATEWAY_BASE_URL').replace(/\/+$/, '');
  const headers = { Authorization: `Bearer ${env('NEON_AI_GATEWAY_TOKEN')}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (cause) {
    throw gatewayError(
      cause && cause.name === 'TimeoutError'
        ? 'AI gateway timed out'
        : `AI gateway request failed: ${(cause && cause.message) || cause}`
    );
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw gatewayError(`AI gateway returned ${res.status}`, {
      status: res.status,
      detail: detail.slice(0, 500),
    });
  }
  return res.json();
}

async function chatComplete({ messages, model, maxTokens }) {
  const body = { model: model || defaultModel(), messages };
  // No output cap unless a caller asks for one. Reasoning models count their
  // hidden reasoning against the cap, so a tight cap can leave no room for
  // the visible answer; the prompt bounds the length instead.
  if (maxTokens) body.max_tokens = maxTokens;

  const data = await request('/v1/chat/completions', {
    method: 'POST',
    body,
    timeoutMs: COMPLETION_TIMEOUT_MS,
  });

  const choice = data.choices && data.choices[0];
  const text = extractText(choice && choice.message && choice.message.content).trim();
  if (!text) {
    throw gatewayError(
      `AI gateway returned an empty message (finish_reason: ${(choice && choice.finish_reason) || 'unknown'})`
    );
  }
  return text;
}

// The live catalog for this branch. Each entry has `id` and `enabled`;
// a disabled entry also carries `unavailable_reason` and `recovery_url`.
async function listModels() {
  const data = await request('/v1/models', { timeoutMs: CATALOG_TIMEOUT_MS });
  return Array.isArray(data && data.data) ? data.data : [];
}

module.exports = { chatComplete, listModels, isConfigured, defaultModel, extractText, DEFAULT_MODEL };
