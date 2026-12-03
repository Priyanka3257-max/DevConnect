const express = require('express');
const { db, createNotification } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/developers/meta - distinct departments and skills for filters
router.get('/meta', requireAuthApi, (req, res) => {
  const departments = db.prepare(
    'SELECT DISTINCT department FROM users ORDER BY department ASC'
  ).all().map((r) => r.department);

  const skills = db.prepare(
    'SELECT DISTINCT name FROM skills ORDER BY name ASC'
  ).all().map((r) => r.name);

  return res.json({ departments, skills });
});

// GET /api/developers - search & filter developer directory
router.get('/', requireAuthApi, (req, res) => {
  const {
    search = '',
    skill = '',
    department = '',
    experience = '',
    availability = ''
  } = req.query;

  const conditions = [];
  const params = [];

  const cleanSearch = String(search).trim();
  if (cleanSearch) {
    const like = `%${cleanSearch}%`;
    conditions.push(`(
      u.full_name LIKE ?
      OR u.employee_id LIKE ?
      OR u.job_role LIKE ?
      OR dp.programming_languages LIKE ?
      OR dp.frameworks_tools LIKE ?
      OR EXISTS (
        SELECT 1 FROM user_skills us2
        JOIN skills s2 ON s2.id = us2.skill_id
        WHERE us2.user_id = u.id AND s2.name LIKE ?
      )
    )`);
    params.push(like, like, like, like, like, like);
  }

  const cleanDept = String(department).trim();
  if (cleanDept) {
    conditions.push('u.department = ?');
    params.push(cleanDept);
  }

  const cleanAvail = String(availability).trim();
  if (cleanAvail) {
    conditions.push('a.status = ?');
    params.push(cleanAvail);
  }

  const cleanSkill = String(skill).trim();
  if (cleanSkill) {
    conditions.push(`EXISTS (
      SELECT 1 FROM user_skills us3
      JOIN skills s3 ON s3.id = us3.skill_id
      WHERE us3.user_id = u.id AND LOWER(s3.name) = LOWER(?)
    )`);
    params.push(cleanSkill);
  }

  const cleanExp = String(experience).trim();
  if (cleanExp === '0-2') {
    conditions.push('COALESCE(dp.years_experience, 0) BETWEEN 0 AND 2');
  } else if (cleanExp === '3-5') {
    conditions.push('COALESCE(dp.years_experience, 0) BETWEEN 3 AND 5');
  } else if (cleanExp === '6+') {
    conditions.push('COALESCE(dp.years_experience, 0) >= 6');
  } else if (cleanExp && !Number.isNaN(Number(cleanExp))) {
    conditions.push('COALESCE(dp.years_experience, 0) >= ?');
    params.push(Number(cleanExp));
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.email, u.job_role, u.department,
           dp.avatar_url, dp.years_experience, dp.programming_languages, dp.frameworks_tools, dp.bio,
           a.status AS availability_status, a.available_hours, a.current_commitments, a.updated_at AS availability_updated_at
    FROM users u
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    ${whereSql}
    ORDER BY
      CASE a.status
        WHEN 'Available' THEN 1
        WHEN 'Partially Available' THEN 2
        WHEN 'Busy' THEN 3
        WHEN 'Unavailable' THEN 4
        ELSE 5
      END,
      u.full_name ASC
  `).all(...params);

  const onlineUsers = req.app.get('onlineUsers') || new Set();

  const skillsStmt = db.prepare(`
    SELECT s.name
    FROM user_skills us
    JOIN skills s ON s.id = us.skill_id
    WHERE us.user_id = ?
    ORDER BY s.name ASC
  `);

  const activeProjStmt = db.prepare(`
    SELECT COUNT(*) AS count
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    WHERE pm.user_id = ? AND p.status != 'Completed'
  `);

  const developers = rows.map((row) => ({
    ...row,
    skills: skillsStmt.all(row.id).map((s) => s.name),
    active_projects_count: Number(activeProjStmt.get(row.id).count || 0),
    is_online: onlineUsers.has(Number(row.id)),
    is_self: Number(row.id) === Number(req.session.userId)
  }));

  return res.json({ developers });
});

// POST /api/developers/:id/collaborate - send a collaboration request or project invite
router.post('/:id/collaborate', requireAuthApi, (req, res) => {
  try {
    const inviteeId = Number(req.params.id);
    const inviterId = Number(req.session.userId);
    const { message = '', projectId = null } = req.body || {};

    if (!Number.isInteger(inviteeId) || inviteeId <= 0) {
      return res.status(400).json({ error: 'Invalid developer ID.' });
    }

    if (inviteeId === inviterId) {
      return res.status(400).json({ error: 'You cannot send a collaboration request to yourself.' });
    }

    const target = db.prepare(`
      SELECT u.id, u.full_name, a.status AS availability_status
      FROM users u
      LEFT JOIN availability a ON a.user_id = u.id
      WHERE u.id = ?
    `).get(inviteeId);

    if (!target) {
      return res.status(404).json({ error: 'Developer not found.' });
    }

    if (target.availability_status === 'Unavailable') {
      return res.status(400).json({
        error: `${target.full_name} is currently Unavailable and not accepting new project or collaboration requests.`
      });
    }

    const inviter = db.prepare('SELECT full_name FROM users WHERE id = ?').get(inviterId);
    const cleanMsg = String(message || '').trim() || `Hi ${target.full_name}, I would like to collaborate with you on an upcoming engineering initiative.`;

    const io = req.app.get('io');

    if (projectId) {
      const projIdNum = Number(projectId);
      const project = db.prepare('SELECT id, title, creator_id FROM projects WHERE id = ?').get(projIdNum);
      if (!project) {
        return res.status(404).json({ error: 'Selected project not found.' });
      }
      if (Number(project.creator_id) !== inviterId) {
        return res.status(403).json({ error: 'Only the project creator can send invitations for that project.' });
      }

      const existingMember = db.prepare(
        'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?'
      ).get(projIdNum, inviteeId);
      if (existingMember) {
        return res.status(409).json({ error: `${target.full_name} is already a member of "${project.title}".` });
      }

      const existingInvite = db.prepare(
        "SELECT id FROM project_invitations WHERE project_id = ? AND invitee_id = ? AND status = 'Pending'"
      ).get(projIdNum, inviteeId);
      if (existingInvite) {
        return res.status(409).json({ error: `A pending invitation already exists for ${target.full_name} on "${project.title}".` });
      }

      const info = db.prepare(`
        INSERT INTO project_invitations (project_id, inviter_id, invitee_id, invitation_type, message, status)
        VALUES (?, ?, ?, 'project', ?, 'Pending')
      `).run(projIdNum, inviterId, inviteeId, cleanMsg);

      const inviteId = Number(info.lastInsertRowid);
      createNotification(io, {
        userId: inviteeId,
        type: 'project_invitation',
        title: 'New Project Invitation',
        message: `${inviter.full_name} invited you to join "${project.title}".`,
        relatedId: inviteId,
        link: '/projects.html'
      });

      return res.status(201).json({
        message: `Project invitation sent to ${target.full_name}.`,
        invitationId: inviteId
      });
    }

    // General collaboration request
    const existingCollab = db.prepare(`
      SELECT id FROM project_invitations
      WHERE project_id IS NULL
        AND invitation_type = 'collaboration'
        AND inviter_id = ?
        AND invitee_id = ?
        AND status = 'Pending'
    `).get(inviterId, inviteeId);

    if (existingCollab) {
      return res.status(409).json({ error: `You already have a pending collaboration request with ${target.full_name}.` });
    }

    const info = db.prepare(`
      INSERT INTO project_invitations (project_id, inviter_id, invitee_id, invitation_type, message, status)
      VALUES (NULL, ?, ?, 'collaboration', ?, 'Pending')
    `).run(inviterId, inviteeId, cleanMsg);

    const inviteId = Number(info.lastInsertRowid);
    createNotification(io, {
      userId: inviteeId,
      type: 'collaboration_request',
      title: 'New Collaboration Request',
      message: `${inviter.full_name} sent you a collaboration request: "${cleanMsg.slice(0, 80)}${cleanMsg.length > 80 ? '...' : ''}"`,
      relatedId: inviteId,
      link: '/projects.html'
    });

    return res.status(201).json({
      message: `Collaboration request sent to ${target.full_name}.`,
      invitationId: inviteId
    });
  } catch (err) {
    console.error('Collaboration request error:', err);
    return res.status(500).json({ error: 'Failed to send collaboration request.' });
  }
});

module.exports = router;
