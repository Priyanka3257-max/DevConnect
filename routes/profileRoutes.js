const express = require('express');
const { db, runInTransaction, upsertSkills } = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');
const { getAuthenticatedUserSummary } = require('./authRoutes');

const router = express.Router();

function buildFullProfile(userId) {
  const base = getAuthenticatedUserSummary(userId);
  if (!base) return null;

  const projects = db.prepare(`
    SELECT p.id, p.title, p.status, p.deadline, pm.role
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    WHERE pm.user_id = ?
    ORDER BY p.created_at DESC
  `).all(userId);

  return {
    ...base,
    projects
  };
}

// GET /api/profile - current user's profile
router.get('/', requireAuthApi, (req, res) => {
  const profile = buildFullProfile(req.session.userId);
  if (!profile) {
    return res.status(404).json({ error: 'Profile not found.' });
  }
  return res.json({ profile });
});

// PUT /api/profile - update current user's profile
router.put('/', requireAuthApi, (req, res) => {
  try {
    const userId = req.session.userId;
    const {
      full_name,
      job_role,
      department,
      avatar_url,
      years_experience,
      programming_languages,
      frameworks_tools,
      bio,
      skills
    } = req.body || {};

    const cleanName = String(full_name || '').trim();
    const cleanRole = String(job_role || '').trim();
    const cleanDept = String(department || '').trim();
    const cleanAvatar = String(avatar_url || '').trim();
    const expNum = Number(years_experience);
    const cleanLangs = String(programming_languages || '').trim();
    const cleanTools = String(frameworks_tools || '').trim();
    const cleanBio = String(bio || '').trim();

    if (!cleanName || !cleanRole || !cleanDept) {
      return res.status(400).json({ error: 'Full name, job role, and department are required.' });
    }

    if (Number.isNaN(expNum) || expNum < 0 || expNum > 60) {
      return res.status(400).json({ error: 'Years of experience must be a valid number between 0 and 60.' });
    }

    if (cleanAvatar && !/^https?:\/\/.+|^data:image\/.+|^\/.+/i.test(cleanAvatar)) {
      return res.status(400).json({ error: 'Avatar URL must be a valid http(s) URL, relative path, or image data URI.' });
    }

    let skillList = [];
    if (Array.isArray(skills)) {
      skillList = skills.map((s) => String(s).trim()).filter(Boolean);
    } else if (typeof skills === 'string') {
      skillList = skills.split(',').map((s) => s.trim()).filter(Boolean);
    }

    runInTransaction(() => {
      db.prepare(`
        UPDATE users
        SET full_name = ?, job_role = ?, department = ?
        WHERE id = ?
      `).run(cleanName, cleanRole, cleanDept, userId);

      db.prepare(`
        UPDATE developer_profiles
        SET avatar_url = ?,
            years_experience = ?,
            programming_languages = ?,
            frameworks_tools = ?,
            bio = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `).run(cleanAvatar, Math.floor(expNum), cleanLangs, cleanTools, cleanBio, userId);

      db.prepare('DELETE FROM user_skills WHERE user_id = ?').run(userId);
      const skillIds = upsertSkills(skillList);
      const insertUserSkill = db.prepare(
        'INSERT OR IGNORE INTO user_skills (user_id, skill_id, proficiency) VALUES (?, ?, ?)'
      );
      for (const sid of skillIds) {
        insertUserSkill.run(userId, sid, 'Proficient');
      }
    });

    const updated = buildFullProfile(userId);
    return res.json({ message: 'Profile updated successfully.', profile: updated });
  } catch (err) {
    console.error('Update profile error:', err);
    return res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// GET /api/profile/:userId - view another developer's profile
router.get('/:userId', requireAuthApi, (req, res) => {
  const targetId = Number(req.params.userId);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return res.status(400).json({ error: 'Invalid developer ID.' });
  }
  const profile = buildFullProfile(targetId);
  if (!profile) {
    return res.status(404).json({ error: 'Developer profile not found.' });
  }
  return res.json({ profile });
});

module.exports = router;
