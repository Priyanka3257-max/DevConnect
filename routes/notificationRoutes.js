const express = require('express');
const { db } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/notifications - list notifications for current user
router.get('/', requireAuthApi, (req, res) => {
  const userId = Number(req.session.userId);
  const { unreadOnly = '' } = req.query;

  const whereUnread = unreadOnly === 'true' ? 'AND is_read = 0' : '';
  const notifications = db.prepare(`
    SELECT *
    FROM notifications
    WHERE user_id = ? ${whereUnread}
    ORDER BY created_at DESC, id DESC
    LIMIT 100
  `).all(userId);

  const unreadRow = db.prepare(
    'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0'
  ).get(userId);

  return res.json({
    notifications,
    unreadCount: unreadRow ? Number(unreadRow.count) : 0
  });
});

// PUT /api/notifications/read-all - mark all notifications read
router.put('/read-all', requireAuthApi, (req, res) => {
  const userId = Number(req.session.userId);
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(userId);
  return res.json({ message: 'All notifications marked as read.', unreadCount: 0 });
});

// PUT /api/notifications/:id/read - mark single notification read
router.put('/:id/read', requireAuthApi, (req, res) => {
  const notifId = Number(req.params.id);
  const userId = Number(req.session.userId);

  const result = db.prepare(
    'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?'
  ).run(notifId, userId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Notification not found.' });
  }

  const unreadRow = db.prepare(
    'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0'
  ).get(userId);

  return res.json({
    message: 'Notification marked as read.',
    unreadCount: unreadRow ? Number(unreadRow.count) : 0
  });
});

module.exports = router;
