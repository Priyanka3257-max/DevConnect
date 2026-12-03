const express = require('express');
const { db } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');
const { getConversationListForUser } = require('./chatRoutes');

const router = express.Router();

// GET /api/dashboard - dynamic SQLite analytics and personalized activity
router.get('/', requireAuthApi, (req, res) => {
  const userId = Number(req.session.userId);
  const onlineUsers = req.app.get('onlineUsers') || new Set();

  const totalDevelopers = Number(db.prepare('SELECT COUNT(*) AS count FROM users').get().count || 0);
  const availableDevelopers = Number(db.prepare("SELECT COUNT(*) AS count FROM availability WHERE status = 'Available'").get().count || 0);
  const busyDevelopers = Number(db.prepare("SELECT COUNT(*) AS count FROM availability WHERE status = 'Busy'").get().count || 0);
  const partiallyAvailableDevelopers = Number(db.prepare("SELECT COUNT(*) AS count FROM availability WHERE status = 'Partially Available'").get().count || 0);
  const unavailableDevelopers = Number(db.prepare("SELECT COUNT(*) AS count FROM availability WHERE status = 'Unavailable'").get().count || 0);
  const activeProjectsCount = Number(db.prepare("SELECT COUNT(*) AS count FROM projects WHERE status != 'Completed'").get().count || 0);
  const pendingInvitationsCount = Number(db.prepare("SELECT COUNT(*) AS count FROM project_invitations WHERE invitee_id = ? AND status = 'Pending'").get(userId).count || 0);

  const recentConversations = getConversationListForUser(userId, onlineUsers).slice(0, 5);

  const recentNotifications = db.prepare(`
    SELECT * FROM notifications
    WHERE user_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 6
  `).all(userId);

  const pendingInvitations = db.prepare(`
    SELECT pi.id, pi.project_id, pi.invitation_type, pi.message, pi.created_at,
           p.title AS project_title,
           u.full_name AS inviter_name, u.job_role AS inviter_role
    FROM project_invitations pi
    LEFT JOIN projects p ON p.id = pi.project_id
    JOIN users u ON u.id = pi.inviter_id
    WHERE pi.invitee_id = ? AND pi.status = 'Pending'
    ORDER BY pi.created_at DESC
    LIMIT 5
  `).all(userId);

  const myProjects = db.prepare(`
    SELECT p.id, p.title, p.status, p.deadline, p.required_team_size, pm.role,
           (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS members_count
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    WHERE pm.user_id = ?
    ORDER BY p.updated_at DESC
    LIMIT 5
  `).all(userId);

  return res.json({
    stats: {
      totalDevelopers,
      availableDevelopers,
      busyDevelopers,
      partiallyAvailableDevelopers,
      unavailableDevelopers,
      activeProjectsCount,
      pendingInvitationsCount
    },
    recentConversations,
    recentNotifications,
    pendingInvitations,
    myProjects
  });
});

module.exports = router;
