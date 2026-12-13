// /api/messages — direct messages between members (Dec 12 meeting).
//   GET                -> your conversations, newest first, with unread counts
//   GET ?with=<userId> -> the thread with that person (marks it read)
//   POST { to, text }  -> send a message (starts the conversation if needed)
// One conversation per pair of people: participant_1 is always the
// smaller id, so the pair has a single row (conversations_pair_key).
const { query } = require('../../lib/db');
const { requireAuth } = require('../../lib/auth');
const { badRequest, notFound, serverError } = require('../../lib/errors');
const { applySecurityHeaders, rateLimit, sanitizeText, isUuid } = require('../../lib/security');
const { loadPeople, poster } = require('../../lib/people');

const ordered = (a, b) => (a < b ? [a, b] : [b, a]);

async function findConversation(me, other) {
  const [p1, p2] = ordered(me, other);
  const rows = await query`SELECT * FROM conversations WHERE participant_1 = ${p1} AND participant_2 = ${p2}`;
  return rows[0] || null;
}

module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'private, no-store');
  if (!rateLimit(req, res, { limit: req.method === 'POST' ? 30 : 120, scope: 'messages-' + req.method })) return;
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  const user = await requireAuth(req, res);
  if (!user) return;

  try {
    if (req.method === 'GET' && req.query?.with !== undefined) {
      const otherId = req.query.with;
      if (!isUuid(otherId) || otherId === user.id) return notFound(res, 'Conversation not found');
      const people = await loadPeople([otherId]);
      if (!people.get(otherId)) return notFound(res, 'Member not found');
      const conversation = await findConversation(user.id, otherId);
      let messages = [];
      if (conversation) {
        messages = await query`
          SELECT id, sender_id, text, created_at, is_read FROM messages
          WHERE conversation_id = ${conversation.id}
          ORDER BY created_at ASC LIMIT 500
        `;
        await query`
          UPDATE messages SET is_read = TRUE
          WHERE conversation_id = ${conversation.id} AND sender_id <> ${user.id} AND is_read = FALSE
        `;
      }
      return res.status(200).json({
        with: poster(people.get(otherId)),
        conversationId: conversation?.id || null,
        messages: messages.map(m => ({ id: m.id, mine: m.sender_id === user.id, text: m.text, createdAt: m.created_at })),
      });
    }

    if (req.method === 'GET') {
      const rows = await query`
        SELECT c.id, c.participant_1, c.participant_2, c.last_message_at,
          (SELECT text FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_text,
          (SELECT count(*)::int FROM messages m
             WHERE m.conversation_id = c.id AND m.sender_id <> ${user.id} AND m.is_read = FALSE) AS unread
        FROM conversations c
        WHERE ${user.id} IN (c.participant_1, c.participant_2) AND c.last_message_at IS NOT NULL
        ORDER BY c.last_message_at DESC LIMIT 100
      `;
      const otherOf = row => (row.participant_1 === user.id ? row.participant_2 : row.participant_1);
      const people = await loadPeople(rows.map(otherOf));
      const conversations = rows.map(row => ({
        id: row.id,
        with: poster(people.get(otherOf(row))),
        lastMessage: row.last_text || '',
        lastMessageAt: row.last_message_at,
        unread: row.unread,
      }));
      return res.status(200).json({ conversations, unread: conversations.reduce((sum, c) => sum + c.unread, 0) });
    }

    const to = req.body?.to;
    const text = sanitizeText(req.body?.text, 2000);
    if (!isUuid(to)) return badRequest(res, 'Choose who to message');
    if (to === user.id) return badRequest(res, "You can't message yourself");
    if (!text) return badRequest(res, 'Write a message first');
    const people = await loadPeople([to]);
    if (!people.get(to)) return notFound(res, 'Member not found');

    const [p1, p2] = ordered(user.id, to);
    await query`
      INSERT INTO conversations (participant_1, participant_2)
      VALUES (${p1}, ${p2})
      ON CONFLICT (participant_1, participant_2) DO NOTHING
    `;
    const conversation = await findConversation(user.id, to);
    const rows = await query`
      INSERT INTO messages (conversation_id, sender_id, text)
      VALUES (${conversation.id}, ${user.id}, ${text})
      RETURNING id, text, created_at
    `;
    await query`UPDATE conversations SET last_message_at = ${rows[0].created_at} WHERE id = ${conversation.id}`;
    return res.status(201).json({
      conversationId: conversation.id,
      message: { id: rows[0].id, mine: true, text: rows[0].text, createdAt: rows[0].created_at },
    });
  } catch (error) {
    console.error('[Messages API]', error);
    return serverError(res);
  }
};
