const express = require('express');
const { db, runInTransaction, createNotification } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

function isConversationMember(conversationId, userId) {
  const row = db.prepare(
    'SELECT 1 AS ok FROM conversation_members WHERE conversation_id = ? AND user_id = ?'
  ).get(conversationId, userId);
  return Boolean(row);
}

function getConversationListForUser(userId, onlineUsers = new Set()) {
  const rows = db.prepare(`
    SELECT c.id, c.type, c.title, c.project_id, c.created_at, cm.last_read_at,
           (
             SELECT COUNT(*)
             FROM messages m
             WHERE m.conversation_id = c.id
               AND m.sender_id != ?
               AND m.created_at > cm.last_read_at
           ) AS unread_count
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
  `).all(userId, userId);

  const lastMsgStmt = db.prepare(`
    SELECT m.id, m.content, m.created_at, m.sender_id, u.full_name AS sender_name
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.conversation_id = ?
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 1
  `);

  const membersStmt = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.job_role, u.department,
           dp.avatar_url, a.status AS availability_status
    FROM conversation_members cm
    JOIN users u ON u.id = cm.user_id
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    WHERE cm.conversation_id = ?
    ORDER BY u.full_name ASC
  `);

  const enriched = rows.map((conv) => {
    const members = membersStmt.all(conv.id).map((m) => ({
      ...m,
      is_online: onlineUsers.has(Number(m.id))
    }));

    const otherUser = conv.type === 'direct'
      ? members.find((m) => Number(m.id) !== Number(userId)) || members[0] || null
      : null;

    const lastMessage = lastMsgStmt.get(conv.id) || null;
    const displayTitle = conv.type === 'direct'
      ? (otherUser ? otherUser.full_name : 'Direct Message')
      : (conv.title || 'Project Team Chat');

    return {
      ...conv,
      unread_count: Number(conv.unread_count || 0),
      display_title: displayTitle,
      other_user: otherUser,
      members,
      member_count: members.length,
      last_message: lastMessage
    };
  });

  enriched.sort((a, b) => {
    const aTime = a.last_message ? a.last_message.created_at : a.created_at;
    const bTime = b.last_message ? b.last_message.created_at : b.created_at;
    return String(bTime).localeCompare(String(aTime));
  });

  return enriched;
}

// GET /api/chat/conversations - list user's direct and project group conversations
router.get('/conversations', requireAuthApi, (req, res) => {
  const userId = Number(req.session.userId);
  const onlineUsers = req.app.get('onlineUsers') || new Set();
  const conversations = getConversationListForUser(userId, onlineUsers);
  return res.json({ conversations });
});

// POST /api/chat/direct - open or create a 1-on-1 conversation with another developer
router.post('/direct', requireAuthApi, (req, res) => {
  try {
    const currentUserId = Number(req.session.userId);
    const targetUserId = Number((req.body || {}).targetUserId);

    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: 'Valid target developer ID is required.' });
    }
    if (targetUserId === currentUserId) {
      return res.status(400).json({ error: 'Cannot start a direct conversation with yourself.' });
    }

    const targetUser = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(targetUserId);
    if (!targetUser) {
      return res.status(404).json({ error: 'Developer not found.' });
    }

    let existing = db.prepare(`
      SELECT c.id
      FROM conversations c
      JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
      JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
      WHERE c.type = 'direct'
      LIMIT 1
    `).get(currentUserId, targetUserId);

    let conversationId;
    if (existing) {
      conversationId = Number(existing.id);
    } else {
      conversationId = runInTransaction(() => {
        const info = db.prepare(
          "INSERT INTO conversations (type, title, project_id) VALUES ('direct', '', NULL)"
        ).run();
        const newId = Number(info.lastInsertRowid);
        db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(newId, currentUserId);
        db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(newId, targetUserId);
        return newId;
      });
    }

    const onlineUsers = req.app.get('onlineUsers') || new Set();
    const conversations = getConversationListForUser(currentUserId, onlineUsers);
    const conversation = conversations.find((c) => Number(c.id) === conversationId);

    return res.json({ conversationId, conversation });
  } catch (err) {
    console.error('Create direct chat error:', err);
    return res.status(500).json({ error: 'Failed to start conversation.' });
  }
});

// GET /api/chat/conversations/:id/messages - get messages (authorized members only) and mark as read
router.get('/conversations/:id/messages', requireAuthApi, (req, res) => {
  const conversationId = Number(req.params.id);
  const userId = Number(req.session.userId);

  if (!Number.isInteger(conversationId) || conversationId <= 0) {
    return res.status(400).json({ error: 'Invalid conversation ID.' });
  }

  if (!isConversationMember(conversationId, userId)) {
    return res.status(403).json({ error: 'Access denied. You are not a member of this conversation.' });
  }

  db.prepare(`
    UPDATE conversation_members
    SET last_read_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE conversation_id = ? AND user_id = ?
  `).run(conversationId, userId);

  const messages = db.prepare(`
    SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
           u.full_name AS sender_name, u.job_role AS sender_role, u.employee_id AS sender_employee_id,
           dp.avatar_url AS sender_avatar
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    WHERE m.conversation_id = ?
    ORDER BY m.created_at ASC, m.id ASC
  `).all(conversationId);

  return res.json({ messages });
});

// POST /api/chat/conversations/:id/read - mark conversation read
router.post('/conversations/:id/read', requireAuthApi, (req, res) => {
  const conversationId = Number(req.params.id);
  const userId = Number(req.session.userId);

  if (!isConversationMember(conversationId, userId)) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  db.prepare(`
    UPDATE conversation_members
    SET last_read_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
    WHERE conversation_id = ? AND user_id = ?
  `).run(conversationId, userId);

  return res.json({ ok: true });
});

// POST /api/chat/conversations/:id/messages - send message via REST (also emits over Socket.IO)
router.post('/conversations/:id/messages', requireAuthApi, (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const userId = Number(req.session.userId);
    const content = String((req.body || {}).content || '').trim();

    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }
    if (!content) {
      return res.status(400).json({ error: 'Message content cannot be empty.' });
    }
    if (!isConversationMember(conversationId, userId)) {
      return res.status(403).json({ error: 'Access denied. You are not a member of this conversation.' });
    }

    const msgId = runInTransaction(() => {
      const info = db.prepare(`
        INSERT INTO messages (conversation_id, sender_id, content, created_at)
        VALUES (?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
      `).run(conversationId, userId, content);

      db.prepare(`
        UPDATE conversation_members
        SET last_read_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
        WHERE conversation_id = ? AND user_id = ?
      `).run(conversationId, userId);

      return Number(info.lastInsertRowid);
    });

    const message = db.prepare(`
      SELECT m.id, m.conversation_id, m.sender_id, m.content, m.created_at,
             u.full_name AS sender_name, u.job_role AS sender_role, u.employee_id AS sender_employee_id,
             dp.avatar_url AS sender_avatar
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      LEFT JOIN developer_profiles dp ON dp.user_id = u.id
      WHERE m.id = ?
    `).get(msgId);

    const io = req.app.get('io');
    if (io && message) {
      const conv = db.prepare('SELECT id, type, title FROM conversations WHERE id = ?').get(conversationId);
      const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(conversationId);

      for (const m of members) {
        io.to(`user:${m.user_id}`).emit('chat:message', message);
        if (Number(m.user_id) !== userId) {
          const preview = content.length > 70 ? `${content.slice(0, 70)}...` : content;
          const title = conv && conv.type === 'group'
            ? `New message in ${conv.title}`
            : `New message from ${message.sender_name}`;
          createNotification(io, {
            userId: m.user_id,
            type: 'new_message',
            title,
            message: `${message.sender_name}: ${preview}`,
            relatedId: conversationId,
            link: `/messages.html?conversationId=${conversationId}`
          });
        }
      }
    }

    return res.status(201).json({ message });
  } catch (err) {
    console.error('Send message error:', err);
    return res.status(500).json({ error: 'Failed to send message.' });
  }
});

module.exports = router;
module.exports.getConversationListForUser = getConversationListForUser;
module.exports.isConversationMember = isConversationMember;
