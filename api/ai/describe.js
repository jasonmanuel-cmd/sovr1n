const { chatComplete, isConfigured } = require('../../lib/ai-gateway');
const { requireAuth } = require('../../lib/auth');
const { badRequest } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText } = require('../../lib/security');

const MAX_INPUT = 200;
const MAX_OUTPUT = 1200;

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  // Every draft spends AI Gateway credits, so count per address and then per
  // signed-in account, under fixed names a changed query string cannot dodge.
  if (!rateLimit(req, res, { limit: 20, scope: 'ai-describe' })) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const user = await requireAuth(req, res);
  if (!user) return;
  if (!rateLimit(req, res, { limit: 10, scope: 'ai-describe:account', id: user.id })) return;

  const { title, kind, category, city, cargoTier, details } = req.body || {};
  const cleanTitle = sanitizeText(title, MAX_INPUT);
  const cleanKind = kind === 'load' ? 'load' : 'listing';

  if (!cleanTitle) return badRequest(res, 'title is required');

  if (!isConfigured()) {
    return res.status(503).json({ error: 'AI writing help is not configured yet.' });
  }

  const prompt = [
    `Write a short, honest marketplace ${cleanKind === 'load' ? 'load posting' : 'listing'} description for sovr1n, a local marketplace in Bakersfield & Kern County.`,
    `Title: ${cleanTitle}`,
    cleanKind === 'load' ? `Cargo tier: ${sanitizeText(cargoTier, 20) || 'unspecified'}` : `Category: ${sanitizeText(category, 60) || 'unspecified'}`,
    `City: ${sanitizeText(city, 100) || 'Bakersfield'}`,
    details ? `Extra details from the poster: ${sanitizeText(details, 600)}` : '',
    'Rules: 2-3 sentences, plain language, no hype, no emojis, no phone numbers or addresses, do not invent facts.',
  ].filter(Boolean).join('\n');

  try {
    const description = await chatComplete({
      messages: [
        { role: 'system', content: 'You write clear, trustworthy local-marketplace copy.' },
        { role: 'user', content: prompt },
      ],
    });

    // The prompt asks for 2-3 sentences; clamp in case a model ignores it.
    return res.status(200).json({ description: description.slice(0, MAX_OUTPUT) });
  } catch (err) {
    if (err.code === 'ai_not_configured') {
      return res.status(503).json({ error: 'AI writing help is not configured yet.' });
    }
    console.error('[AI describe]', err.message, err.detail || '');
    return res.status(502).json({ error: 'AI writing help is unavailable right now.' });
  }
};
