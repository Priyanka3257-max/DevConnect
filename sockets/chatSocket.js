const { db, runInTransaction, createNotification } = require('../database/db');
const { isConversationMember } = require('../routes/chatRoutes');

/**
 * Configure Socket.IO real-time messaging, presence, typing, and availability updates.
 * @param {import('socket.io').Server} io
 * @param {Set<number>} onlineUsers
 */
function setupSocketHandlers(io, onlineUsers) {
  io.on('connection', (socket) => {
    const req = socket.request;
    const userId = req.session && req.session.userId ? Number(req.session.userId) : null;

    if (!userId) {
      socket.disconnect(true);
      return;
    }

    const userRow = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(userId);
    if (!userRow) {
      socket.disconnect(true);
      return;
    }

    // Track user presence (handle multiple open tabs per user cleanly)
    socket.data.userId = userId;
    socket.data.userName = userRow.full_name;
    socket.join(`user:${userId}`);

    const wasOffline = !onlineUsers.has(userId);
    onlineUsers.add(userId);

    // Join all conversations this user belongs to
    const memberConvs = db.prepare(
      'SELECT conversation_id FROM conversation_members WHERE user_id = ?'
    ).all(userId);
    for (const c of memberConvs) {
      socket.join(`conversation:${c.conversation_id}`);
    }

    if (wasOffline) {
      io.emit('presence:update', {
        userId,
        isOnline: true,
        onlineUserIds: Array.from(onlineUsers)
      });
    } else {
      socket.emit('presence:update', {
        userId,
        isOnline: true,
        onlineUserIds: Array.from(onlineUsers)
      });
    }

    // Join a specific conversation room after membership check
    socket.on('chat:join', (conversationId) => {
      const convId = Number(conversationId);
      if (!Number.isInteger(convId) || !isConversationMember(convId, userId)) {
        socket.emit('chat:error', { error: 'Unauthorized conversation access.' });
        return;
      }
      socket.join(`conversation:${convId}`);
    });

    // Real-time typing indicator
    socket.on('chat:typing', ({ conversationId, isTyping }) => {
      const convId = Number(conversationId);
      if (!Number.isInteger(convId) || !isConversationMember(convId, userId)) {
        return;
      }
      const members = db.prepare(
        'SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?'
      ).all(convId, userId);

      for (const m of members) {
        io.to(`user:${m.user_id}`).emit('chat:typing', {
          conversationId: convId,
          userId,
          userName: userRow.full_name,
          isTyping: Boolean(isTyping)
        });
      }
    });

    // Real-time message send
    socket.on('chat:send', ({ conversationId, content }, callback) => {
      try {
        const convId = Number(conversationId);
        const cleanContent = String(content || '').trim();

        if (!Number.isInteger(convId) || !cleanContent) {
          if (typeof callback === 'function') callback({ error: 'Message cannot be empty.' });
          return;
        }
        if (!isConversationMember(convId, userId)) {
          if (typeof callback === 'function') callback({ error: 'Access denied to this conversation.' });
          return;
        }

        const msgId = runInTransaction(() => {
          const info = db.prepare(`
            INSERT INTO messages (conversation_id, sender_id, content, created_at)
            VALUES (?, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
          `).run(convId, userId, cleanContent);

          db.prepare(`
            UPDATE conversation_members
            SET last_read_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
            WHERE conversation_id = ? AND user_id = ?
          `).run(convId, userId);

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

        const conv = db.prepare('SELECT id, type, title FROM conversations WHERE id = ?').get(convId);
        const members = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(convId);

        for (const m of members) {
          io.to(`user:${m.user_id}`).emit('chat:message', message);

          if (Number(m.user_id) !== userId) {
            const preview = cleanContent.length > 70 ? `${cleanContent.slice(0, 70)}...` : cleanContent;
            const title = conv && conv.type === 'group'
              ? `New message in ${conv.title}`
              : `New message from ${message.sender_name}`;
            createNotification(io, {
              userId: m.user_id,
              type: 'new_message',
              title,
              message: `${message.sender_name}: ${preview}`,
              relatedId: convId,
              link: `/messages.html?conversationId=${convId}`
            });
          }
        }

        if (typeof callback === 'function') {
          callback({ message });
        }
      } catch (err) {
        console.error('Socket chat:send error:', err);
        if (typeof callback === 'function') {
          callback({ error: 'Failed to send message.' });
        }
      }
    });

    // Mark conversation read via socket
    socket.on('chat:markRead', ({ conversationId }) => {
      const convId = Number(conversationId);
      if (!Number.isInteger(convId) || !isConversationMember(convId, userId)) return;
      db.prepare(`
        UPDATE conversation_members
        SET last_read_at = strftime('%Y-%m-%d %H:%M:%f', 'now')
        WHERE conversation_id = ? AND user_id = ?
      `).run(convId, userId);
    });

    socket.on('disconnect', () => {
      // Only mark offline if no other sockets remain in user:<id> room
      const room = io.sockets.adapter.rooms.get(`user:${userId}`);
      if (!room || room.size === 0) {
        onlineUsers.delete(userId);
        io.emit('presence:update', {
          userId,
          isOnline: false,
          onlineUserIds: Array.from(onlineUsers)
        });
      }
    });
  });
}

module.exports = { setupSocketHandlers };
