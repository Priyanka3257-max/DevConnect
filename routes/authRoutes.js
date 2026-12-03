const express = require('express');
const bcrypt = require('bcrypt');
const { db, runInTransaction } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

function getAuthenticatedUserSummary(userId) {
  const user = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.email, u.job_role, u.department, u.created_at,
           dp.avatar_url, dp.years_experience, dp.programming_languages, dp.frameworks_tools, dp.bio,
           a.status AS availability_status, a.available_hours, a.current_commitments, a.updated_at AS availability_updated_at
    FROM users u
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    WHERE u.id = ?
  `).get(userId);

  if (!user) return null;

  const skills = db.prepare(`
    SELECT s.name, s.category, us.proficiency
    FROM user_skills us
    JOIN skills s ON s.id = us.skill_id
    WHERE us.user_id = ?
    ORDER BY s.name ASC
  `).all(userId);

  const unreadNotifRow = db.prepare(
    'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0'
  ).get(userId);

  const unreadMsgRow = db.prepare(`
    SELECT COUNT(*) AS count
    FROM messages m
    JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
    WHERE cm.user_id = ?
      AND m.sender_id != ?
      AND m.created_at > cm.last_read_at
  `).get(userId, userId);

  const pendingInvRow = db.prepare(
    "SELECT COUNT(*) AS count FROM project_invitations WHERE invitee_id = ? AND status = 'Pending'"
  ).get(userId);

  return {
    ...user,
    skills: skills.map((s) => s.name),
    skillDetails: skills,
    unreadNotifications: unreadNotifRow ? Number(unreadNotifRow.count) : 0,
    unreadMessages: unreadMsgRow ? Number(unreadMsgRow.count) : 0,
    pendingInvitations: pendingInvRow ? Number(pendingInvRow.count) : 0
  };
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const {
      full_name,
      employee_id,
      email,
      password,
      job_role,
      department
    } = req.body || {};

    const cleanName = String(full_name || '').trim();
    const cleanEmpId = String(employee_id || '').trim().toUpperCase();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '');
    const cleanRole = String(job_role || '').trim();
    const cleanDept = String(department || '').trim();

    if (!cleanName || !cleanEmpId || !cleanEmail || !cleanPassword || !cleanRole || !cleanDept) {
      return res.status(400).json({ error: 'All registration fields are required.' });
    }

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid official email address.' });
    }

    if (cleanPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const existingEmp = db.prepare('SELECT id FROM users WHERE LOWER(employee_id) = LOWER(?)').get(cleanEmpId);
    if (existingEmp) {
      return res.status(409).json({ error: 'Employee ID is already registered.' });
    }

    const existingEmail = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: 'Official email is already registered.' });
    }

    const passwordHash = await bcrypt.hash(cleanPassword, 10);

    const userId = runInTransaction(() => {
      const info = db.prepare(`
        INSERT INTO users (full_name, employee_id, email, password_hash, job_role, department)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(cleanName, cleanEmpId, cleanEmail, passwordHash, cleanRole, cleanDept);

      const newId = Number(info.lastInsertRowid);

      db.prepare(`
        INSERT INTO developer_profiles (user_id, avatar_url, years_experience, programming_languages, frameworks_tools, bio)
        VALUES (?, '', 0, '', '', '')
      `).run(newId);

      db.prepare(`
        INSERT INTO availability (user_id, status, available_hours, current_commitments)
        VALUES (?, 'Available', 40, '')
      `).run(newId);

      return newId;
    });

    req.session.userId = userId;
    const user = getAuthenticatedUserSummary(userId);
    return res.status(201).json({ message: 'Registration successful.', user });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { identifier, email, password } = req.body || {};
    const loginKey = String(identifier || email || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!loginKey || !rawPassword) {
      return res.status(400).json({ error: 'Email/Employee ID and password are required.' });
    }

    const userRow = db.prepare(`
      SELECT id, password_hash
      FROM users
      WHERE LOWER(email) = ? OR LOWER(employee_id) = ?
    `).get(loginKey, loginKey);

    if (!userRow) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const valid = await bcrypt.compare(rawPassword, userRow.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    req.session.userId = Number(userRow.id);
    const user = getAuthenticatedUserSummary(Number(userRow.id));
    return res.json({ message: 'Login successful.', user });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Internal server error during login.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  if (!req.session) {
    return res.json({ message: 'Logged out.' });
  }
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to log out cleanly.' });
    }
    res.clearCookie('devconnect.sid');
    return res.json({ message: 'Logged out successfully.' });
  });
});

// GET /api/auth/me
router.get('/me', requireAuthApi, (req, res) => {
  const user = getAuthenticatedUserSummary(req.session.userId);
  if (!user) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: 'Session user no longer exists.' });
  }
  return res.json({ user });
});

module.exports = router;
module.exports.getAuthenticatedUserSummary = getAuthenticatedUserSummary;
