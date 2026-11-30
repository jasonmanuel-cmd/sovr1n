const { supabaseAdmin } = require('../../lib/supabase-admin');
const { badRequest, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit } = require('../../lib/security');

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  if (!rateLimit(req, res, { limit: 60 })) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { q, city, type, category } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));

  if (!q) return badRequest(res, 'Search query (q) is required');

  const offset = (page - 1) * limit;
  const searchTags = q.toLowerCase().split(/\s+/).filter(Boolean);
  // Strip characters that would break the PostgREST `or=` syntax.
  const textQuery = q.replace(/[%_,()'"\\]/g, ' ').trim();

  try {
    const base = () => supabaseAdmin
      .from('listings')
      .select('*, users(full_name, avatar_url)')
      .eq('is_active', true);

    const applyFilters = (query) => {
      if (city) query = query.eq('city', city);
      if (type) query = query.eq('type', type);
      if (category) query = query.eq('category', category);
      return query;
    };

    const requests = [];
    // Match words in the title or description…
    if (textQuery) {
      requests.push(
        applyFilters(base().or(`title.ilike.%${textQuery}%,description.ilike.%${textQuery}%`))
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1)
      );
    }
    // …and any overlap with tags.
    if (searchTags.length) {
      requests.push(
        applyFilters(base().overlaps('tags', searchTags))
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1)
      );
    }

    const results = await Promise.all(requests);
    for (const result of results) {
      if (result.error) return serverError(res, result.error.message);
    }

    const byId = new Map();
    for (const result of results) {
      for (const row of result.data || []) byId.set(row.id, row);
    }
    const listings = [...byId.values()]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit);
    const resultsCount = listings.length;

    if (resultsCount === 0) {
      await supabaseAdmin.from('search_log').insert({
        query: q,
        city: city || 'Bakersfield',
        results_count: 0,
      });
    }

    return res.status(200).json({
      listings,
      total: resultsCount,
      query: q,
      page: parseInt(page),
      limit: parseInt(limit),
    });
  } catch (err) {
    return serverError(res, err.message);
  }
};
