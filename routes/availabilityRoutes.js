const express = require('express');
const { db } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

const VALID_STATUSES = ['Available', 'Busy', 'Partially Available', 'Unavailable'];

// GET /api/availability - all developers' availability and current commitments
router.get('/', requireAuthApi, (req, res) => {
  const { status = '', department = '' } = req.query;

  const conditions = [];
  const params = [];

  if (status && VALID_STATUSES.includes(status)) {
    conditions.push('a.status = ?');
    params.push(status);
  }
  if (department) {
    conditions.push('u.department = ?');
    params.push(department);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.job_role, u.department,
           dp.avatar_url, dp.years_experience,
           a.status, a.available_hours, a.current_commitments, a.updated_at
    FROM users u
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    ${whereSql}
    ORDER BY
      CASE WHEN u.id = ? THEN 0 ELSE 1 END,
      CASE a.status
        WHEN 'Available' THEN 1
        WHEN 'Partially Available' THEN 2
        WHEN 'Busy' THEN 3
        WHEN 'Unavailable' THEN 4
        ELSE 5
      END,
      u.full_name ASC
  `).all(...params, req.session.userId);

  const projectsStmt = db.prepare(`
    SELECT p.id, p.title, p.status, p.deadline, pm.role
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    WHERE pm.user_id = ? AND p.status != 'Completed'
    ORDER BY p.deadline ASC
  `);

  const onlineUsers = req.app.get('onlineUsers') || new Set();

  const records = rows.map((r) => ({
    ...r,
    active_projects: projectsStmt.all(r.id),
    is_online: onlineUsers.has(Number(r.id)),
    is_self: Number(r.id) === Number(req.session.userId)
  }));

  return res.json({ availability: records });
});

// PUT /api/availability - update current user's availability in real time
router.put('/', requireAuthApi, (req, res) => {
  try {
    const userId = Number(req.session.userId);
    const { status, available_hours, current_commitments } = req.body || {};

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Allowed values: ${VALID_STATUSES.join(', ')}.`
      });
    }

    const hoursNum = Number(available_hours);
    if (Number.isNaN(hoursNum) || hoursNum < 0 || hoursNum > 80) {
      return res.status(400).json({ error: 'Available working hours must be between 0 and 80 hrs/week.' });
    }

    const cleanCommitments = String(current_commitments || '').trim();

    db.prepare(`
      UPDATE availability
      SET status = ?,
          available_hours = ?,
          current_commitments = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(status, Math.round(hoursNum), cleanCommitments, userId);

    const updated = db.prepare(`
      SELECT u.id AS user_id, u.full_name, u.employee_id, u.job_role, u.department,
             a.status, a.available_hours, a.current_commitments, a.updated_at
      FROM users u
      JOIN availability a ON a.user_id = u.id
      WHERE u.id = ?
    `).get(userId);

    const io = req.app.get('io');
    if (io && updated) {
      io.emit('availability:updated', updated);
    }

    return res.json({
      message: 'Availability status updated.',
      availability: updated
    });
  } catch (err) {
    console.error('Update availability error:', err);
    return res.status(500).json({ error: 'Failed to update availability.' });
  }
});

module.exports = router;
