const express = require('express');
const {
  db,
  runInTransaction,
  upsertSkills,
  syncProjectGroupConversation,
  createNotification
} = require('../database/db');
const { requireAuthApi } = require('../middleware/authMiddleware');

const router = express.Router();

const VALID_PROJECT_STATUSES = ['Planning', 'Recruiting', 'In Progress', 'Completed'];

function hydrateProject(projectRow, currentUserId) {
  if (!projectRow) return null;

  const requiredSkills = db.prepare(`
    SELECT s.name
    FROM project_required_skills prs
    JOIN skills s ON s.id = prs.skill_id
    WHERE prs.project_id = ?
    ORDER BY s.name ASC
  `).all(projectRow.id).map((r) => r.name);

  const members = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.job_role, u.department,
           dp.avatar_url, a.status AS availability_status, pm.role, pm.joined_at
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    WHERE pm.project_id = ?
    ORDER BY CASE WHEN pm.role = 'Lead' THEN 0 ELSE 1 END, pm.joined_at ASC
  `).all(projectRow.id);

  const pendingInvitations = db.prepare(`
    SELECT pi.id, pi.invitee_id, pi.message, pi.status, pi.created_at,
           u.full_name AS invitee_name, u.employee_id AS invitee_employee_id,
           u.job_role AS invitee_role, a.status AS invitee_availability
    FROM project_invitations pi
    JOIN users u ON u.id = pi.invitee_id
    LEFT JOIN availability a ON a.user_id = u.id
    WHERE pi.project_id = ? AND pi.status = 'Pending'
    ORDER BY pi.created_at DESC
  `).all(projectRow.id);

  const groupConv = db.prepare(
    "SELECT id FROM conversations WHERE project_id = ? AND type = 'group'"
  ).get(projectRow.id);

  const isCreator = Number(projectRow.creator_id) === Number(currentUserId);
  const isMember = members.some((m) => Number(m.id) === Number(currentUserId));
  const myPendingInvite = pendingInvitations.find((inv) => Number(inv.invitee_id) === Number(currentUserId));
  const remainingSlots = Math.max(0, Number(projectRow.required_team_size) - members.length);

  return {
    ...projectRow,
    required_skills: requiredSkills,
    members,
    pending_invitations: isCreator ? pendingInvitations : [],
    my_pending_invitation: myPendingInvite || null,
    members_count: members.length,
    remaining_slots: remainingSlots,
    is_creator: isCreator,
    is_member: isMember,
    conversation_id: groupConv ? Number(groupConv.id) : null
  };
}

// GET /api/projects/invitations/mine - incoming and outgoing invitations & collaboration requests
router.get('/invitations/mine', requireAuthApi, (req, res) => {
  const userId = Number(req.session.userId);

  const incoming = db.prepare(`
    SELECT pi.*,
           p.title AS project_title, p.status AS project_status, p.duration AS project_duration, p.deadline AS project_deadline,
           inviter.full_name AS inviter_name, inviter.job_role AS inviter_role, inviter.department AS inviter_department,
           inviter.employee_id AS inviter_employee_id
    FROM project_invitations pi
    LEFT JOIN projects p ON p.id = pi.project_id
    JOIN users inviter ON inviter.id = pi.inviter_id
    WHERE pi.invitee_id = ?
    ORDER BY CASE WHEN pi.status = 'Pending' THEN 0 ELSE 1 END, pi.created_at DESC
  `).all(userId);

  const outgoing = db.prepare(`
    SELECT pi.*,
           p.title AS project_title,
           invitee.full_name AS invitee_name, invitee.job_role AS invitee_role, invitee.department AS invitee_department,
           invitee.employee_id AS invitee_employee_id, a.status AS invitee_availability
    FROM project_invitations pi
    LEFT JOIN projects p ON p.id = pi.project_id
    JOIN users invitee ON invitee.id = pi.invitee_id
    LEFT JOIN availability a ON a.user_id = invitee.id
    WHERE pi.inviter_id = ?
    ORDER BY CASE WHEN pi.status = 'Pending' THEN 0 ELSE 1 END, pi.created_at DESC
  `).all(userId);

  return res.json({ incoming, outgoing });
});

// GET /api/projects - list all projects
router.get('/', requireAuthApi, (req, res) => {
  const { status = '', search = '', filter = '' } = req.query;
  const userId = Number(req.session.userId);

  const conditions = [];
  const params = [];

  if (status && VALID_PROJECT_STATUSES.includes(status)) {
    conditions.push('p.status = ?');
    params.push(status);
  }

  const cleanSearch = String(search || '').trim();
  if (cleanSearch) {
    const like = `%${cleanSearch}%`;
    conditions.push(`(
      p.title LIKE ? OR p.description LIKE ? OR EXISTS (
        SELECT 1 FROM project_required_skills prs2
        JOIN skills s2 ON s2.id = prs2.skill_id
        WHERE prs2.project_id = p.id AND s2.name LIKE ?
      )
    )`);
    params.push(like, like, like);
  }

  if (filter === 'mine') {
    conditions.push(`(
      p.creator_id = ? OR EXISTS (
        SELECT 1 FROM project_members pm2 WHERE pm2.project_id = p.id AND pm2.user_id = ?
      )
    )`);
    params.push(userId, userId);
  } else if (filter === 'created') {
    conditions.push('p.creator_id = ?');
    params.push(userId);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db.prepare(`
    SELECT p.*, u.full_name AS creator_name, u.job_role AS creator_role, u.employee_id AS creator_employee_id
    FROM projects p
    JOIN users u ON u.id = p.creator_id
    ${whereSql}
    ORDER BY p.created_at DESC
  `).all(...params);

  const projects = rows.map((row) => hydrateProject(row, userId));
  return res.json({ projects });
});

// GET /api/projects/:id - detailed project + skill-matched developer candidates
router.get('/:id', requireAuthApi, (req, res) => {
  const projectId = Number(req.params.id);
  const userId = Number(req.session.userId);

  if (!Number.isInteger(projectId) || projectId <= 0) {
    return res.status(400).json({ error: 'Invalid project ID.' });
  }

  const row = db.prepare(`
    SELECT p.*, u.full_name AS creator_name, u.job_role AS creator_role, u.employee_id AS creator_employee_id
    FROM projects p
    JOIN users u ON u.id = p.creator_id
    WHERE p.id = ?
  `).get(projectId);

  if (!row) {
    return res.status(404).json({ error: 'Project not found.' });
  }

  const project = hydrateProject(row, userId);

  // Find candidate developers not yet in the project, scored by required skill overlap & availability
  const reqSkillsLower = project.required_skills.map((s) => s.toLowerCase());
  const allDevs = db.prepare(`
    SELECT u.id, u.full_name, u.employee_id, u.job_role, u.department,
           dp.avatar_url, dp.years_experience,
           a.status AS availability_status, a.available_hours
    FROM users u
    LEFT JOIN developer_profiles dp ON dp.user_id = u.id
    LEFT JOIN availability a ON a.user_id = u.id
    WHERE u.id NOT IN (SELECT user_id FROM project_members WHERE project_id = ?)
    ORDER BY u.full_name ASC
  `).all(projectId);

  const devSkillsStmt = db.prepare(`
    SELECT s.name FROM user_skills us JOIN skills s ON s.id = us.skill_id WHERE us.user_id = ?
  `);
  const pendingInviteSet = new Set(
    db.prepare("SELECT invitee_id FROM project_invitations WHERE project_id = ? AND status = 'Pending'")
      .all(projectId)
      .map((r) => Number(r.invitee_id))
  );

  const candidates = allDevs.map((dev) => {
    const devSkills = devSkillsStmt.all(dev.id).map((s) => s.name);
    const matchedSkills = devSkills.filter((s) => reqSkillsLower.includes(s.toLowerCase()));
    return {
      ...dev,
      skills: devSkills,
      matched_skills: matchedSkills,
      match_count: matchedSkills.length,
      already_invited: pendingInviteSet.has(Number(dev.id))
    };
  }).sort((a, b) => {
    if (b.match_count !== a.match_count) return b.match_count - a.match_count;
    const rank = { Available: 1, 'Partially Available': 2, Busy: 3, Unavailable: 4 };
    return (rank[a.availability_status] || 5) - (rank[b.availability_status] || 5);
  });

  return res.json({ project, candidates });
});

// POST /api/projects - create a new project
router.post('/', requireAuthApi, (req, res) => {
  try {
    const creatorId = Number(req.session.userId);
    const {
      title,
      description,
      required_skills,
      duration,
      required_team_size,
      deadline,
      status = 'Planning'
    } = req.body || {};

    const cleanTitle = String(title || '').trim();
    const cleanDesc = String(description || '').trim();
    const cleanDuration = String(duration || '').trim();
    const cleanDeadline = String(deadline || '').trim();
    const teamSize = Number(required_team_size);
    const cleanStatus = VALID_PROJECT_STATUSES.includes(status) ? status : 'Planning';

    if (!cleanTitle || !cleanDesc || !cleanDuration || !cleanDeadline) {
      return res.status(400).json({ error: 'Title, description, duration, and deadline are required.' });
    }
    if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 50) {
      return res.status(400).json({ error: 'Required team size must be a whole number between 1 and 50.' });
    }

    let skillNames = [];
    if (Array.isArray(required_skills)) {
      skillNames = required_skills.map((s) => String(s).trim()).filter(Boolean);
    } else if (typeof required_skills === 'string') {
      skillNames = required_skills.split(',').map((s) => s.trim()).filter(Boolean);
    }

    if (skillNames.length === 0) {
      return res.status(400).json({ error: 'Please specify at least one required technical skill.' });
    }

    const projectId = runInTransaction(() => {
      const info = db.prepare(`
        INSERT INTO projects (title, description, duration, required_team_size, deadline, status, creator_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(cleanTitle, cleanDesc, cleanDuration, teamSize, cleanDeadline, cleanStatus, creatorId);

      const newProjectId = Number(info.lastInsertRowid);

      const skillIds = upsertSkills(skillNames);
      const insertReqSkill = db.prepare(
        'INSERT OR IGNORE INTO project_required_skills (project_id, skill_id) VALUES (?, ?)'
      );
      for (const sid of skillIds) {
        insertReqSkill.run(newProjectId, sid);
      }

      db.prepare(
        "INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'Lead')"
      ).run(newProjectId, creatorId);

      syncProjectGroupConversation(newProjectId);
      return newProjectId;
    });

    const row = db.prepare(`
      SELECT p.*, u.full_name AS creator_name, u.job_role AS creator_role, u.employee_id AS creator_employee_id
      FROM projects p JOIN users u ON u.id = p.creator_id WHERE p.id = ?
    `).get(projectId);

    return res.status(201).json({
      message: 'Project created successfully.',
      project: hydrateProject(row, creatorId)
    });
  } catch (err) {
    console.error('Create project error:', err);
    return res.status(500).json({ error: 'Failed to create project.' });
  }
});

// PUT /api/projects/:id - update project details/status (creator only)
router.put('/:id', requireAuthApi, (req, res) => {
  try {
    const projectId = Number(req.params.id);
    const userId = Number(req.session.userId);
    const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

    if (!existing) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    if (Number(existing.creator_id) !== userId) {
      return res.status(403).json({ error: 'Only the project creator can update project settings.' });
    }

    const {
      title = existing.title,
      description = existing.description,
      duration = existing.duration,
      required_team_size = existing.required_team_size,
      deadline = existing.deadline,
      status = existing.status,
      required_skills
    } = req.body || {};

    const cleanTitle = String(title).trim();
    const cleanDesc = String(description).trim();
    const cleanDuration = String(duration).trim();
    const cleanDeadline = String(deadline).trim();
    const teamSize = Number(required_team_size);

    if (!cleanTitle || !cleanDesc || !cleanDuration || !cleanDeadline) {
      return res.status(400).json({ error: 'Title, description, duration, and deadline cannot be empty.' });
    }
    if (!Number.isInteger(teamSize) || teamSize < 1 || teamSize > 50) {
      return res.status(400).json({ error: 'Required team size must be between 1 and 50.' });
    }
    if (!VALID_PROJECT_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Invalid project status.' });
    }

    runInTransaction(() => {
      db.prepare(`
        UPDATE projects
        SET title = ?, description = ?, duration = ?, required_team_size = ?, deadline = ?, status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(cleanTitle, cleanDesc, cleanDuration, teamSize, cleanDeadline, status, projectId);

      if (required_skills !== undefined) {
        let skillNames = [];
        if (Array.isArray(required_skills)) {
          skillNames = required_skills.map((s) => String(s).trim()).filter(Boolean);
        } else if (typeof required_skills === 'string') {
          skillNames = required_skills.split(',').map((s) => s.trim()).filter(Boolean);
        }
        if (skillNames.length > 0) {
          db.prepare('DELETE FROM project_required_skills WHERE project_id = ?').run(projectId);
          const skillIds = upsertSkills(skillNames);
          const ins = db.prepare('INSERT OR IGNORE INTO project_required_skills (project_id, skill_id) VALUES (?, ?)');
          for (const sid of skillIds) {
            ins.run(projectId, sid);
          }
        }
      }

      syncProjectGroupConversation(projectId);
    });

    if (status !== existing.status) {
      const io = req.app.get('io');
      const members = db.prepare('SELECT user_id FROM project_members WHERE project_id = ? AND user_id != ?').all(projectId, userId);
      for (const m of members) {
        createNotification(io, {
          userId: m.user_id,
          type: 'team_update',
          title: 'Project Status Updated',
          message: `"${cleanTitle}" status changed from ${existing.status} to ${status}.`,
          relatedId: projectId,
          link: '/projects.html'
        });
      }
    }

    const row = db.prepare(`
      SELECT p.*, u.full_name AS creator_name, u.job_role AS creator_role, u.employee_id AS creator_employee_id
      FROM projects p JOIN users u ON u.id = p.creator_id WHERE p.id = ?
    `).get(projectId);

    return res.json({
      message: 'Project updated successfully.',
      project: hydrateProject(row, userId)
    });
  } catch (err) {
    console.error('Update project error:', err);
    return res.status(500).json({ error: 'Failed to update project.' });
  }
});

// POST /api/projects/:id/invite - invite developer to project (requires acceptance before membership)
router.post('/:id/invite', requireAuthApi, (req, res) => {
  try {
    const projectId = Number(req.params.id);
    const inviterId = Number(req.session.userId);
    const { inviteeId, message = '' } = req.body || {};
    const targetId = Number(inviteeId);

    if (!Number.isInteger(projectId) || !Number.isInteger(targetId)) {
      return res.status(400).json({ error: 'Valid project ID and developer ID are required.' });
    }

    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
    if (!project) {
      return res.status(404).json({ error: 'Project not found.' });
    }
    if (Number(project.creator_id) !== inviterId) {
      return res.status(403).json({ error: 'Only the project creator can send project invitations.' });
    }
    if (targetId === inviterId) {
      return res.status(400).json({ error: 'You are already the project lead.' });
    }

    const target = db.prepare(`
      SELECT u.id, u.full_name, a.status AS availability_status
      FROM users u
      LEFT JOIN availability a ON a.user_id = u.id
      WHERE u.id = ?
    `).get(targetId);

    if (!target) {
      return res.status(404).json({ error: 'Developer not found.' });
    }

    if (target.availability_status === 'Unavailable') {
      return res.status(400).json({
        error: `${target.full_name} is currently Unavailable and cannot be invited or added to a project.`
      });
    }

    const alreadyMember = db.prepare(
      'SELECT id FROM project_members WHERE project_id = ? AND user_id = ?'
    ).get(projectId, targetId);
    if (alreadyMember) {
      return res.status(409).json({ error: `${target.full_name} is already a member of this project.` });
    }

    const existingPending = db.prepare(
      "SELECT id FROM project_invitations WHERE project_id = ? AND invitee_id = ? AND status = 'Pending'"
    ).get(projectId, targetId);
    if (existingPending) {
      return res.status(409).json({ error: `A pending invitation has already been sent to ${target.full_name}.` });
    }

    const inviter = db.prepare('SELECT full_name FROM users WHERE id = ?').get(inviterId);
    const cleanMsg = String(message || '').trim() || `You have been invited to join "${project.title}".`;

    const info = db.prepare(`
      INSERT INTO project_invitations (project_id, inviter_id, invitee_id, invitation_type, message, status)
      VALUES (?, ?, ?, 'project', ?, 'Pending')
    `).run(projectId, inviterId, targetId, cleanMsg);

    const invitationId = Number(info.lastInsertRowid);
    const io = req.app.get('io');

    createNotification(io, {
      userId: targetId,
      type: 'project_invitation',
      title: 'New Project Invitation',
      message: `${inviter.full_name} invited you to join "${project.title}".`,
      relatedId: invitationId,
      link: '/projects.html'
    });

    return res.status(201).json({
      message: `Invitation sent to ${target.full_name}. They must accept it before joining the team.`,
      invitationId
    });
  } catch (err) {
    console.error('Project invite error:', err);
    return res.status(500).json({ error: 'Failed to send invitation.' });
  }
});

// POST /api/projects/invitations/:invitationId/respond - accept or reject an invitation/collaboration request
router.post('/invitations/:invitationId/respond', requireAuthApi, (req, res) => {
  try {
    const invitationId = Number(req.params.invitationId);
    const userId = Number(req.session.userId);
    const { action } = req.body || {};

    if (!['accept', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'Action must be "accept" or "reject".' });
    }

    const invite = db.prepare('SELECT * FROM project_invitations WHERE id = ?').get(invitationId);
    if (!invite) {
      return res.status(404).json({ error: 'Invitation not found.' });
    }
    if (Number(invite.invitee_id) !== userId) {
      return res.status(403).json({ error: 'You are not authorized to respond to this invitation.' });
    }
    if (invite.status !== 'Pending') {
      return res.status(400).json({ error: `This invitation has already been ${invite.status.toLowerCase()}.` });
    }

    const responder = db.prepare('SELECT full_name FROM users WHERE id = ?').get(userId);
    const newStatus = action === 'accept' ? 'Accepted' : 'Rejected';
    const io = req.app.get('io');

    let conversationId = null;

    runInTransaction(() => {
      db.prepare(`
        UPDATE project_invitations
        SET status = ?, responded_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(newStatus, invitationId);

      if (action === 'accept') {
        if (invite.project_id) {
          db.prepare(
            "INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, 'Member')"
          ).run(invite.project_id, userId);

          conversationId = syncProjectGroupConversation(invite.project_id);
        } else {
          // Collaboration request accepted -> ensure direct 1-on-1 conversation exists
          const existingDm = db.prepare(`
            SELECT c.id
            FROM conversations c
            JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
            JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
            WHERE c.type = 'direct'
            LIMIT 1
          `).get(invite.inviter_id, userId);

          if (existingDm) {
            conversationId = Number(existingDm.id);
          } else {
            const convInfo = db.prepare(
              "INSERT INTO conversations (type, title, project_id) VALUES ('direct', '', NULL)"
            ).run();
            conversationId = Number(convInfo.lastInsertRowid);
            db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conversationId, invite.inviter_id);
            db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conversationId, userId);
          }
        }
      }
    });

    if (invite.project_id) {
      const project = db.prepare('SELECT id, title FROM projects WHERE id = ?').get(invite.project_id);
      createNotification(io, {
        userId: invite.inviter_id,
        type: 'invitation_response',
        title: action === 'accept' ? 'Project Invitation Accepted' : 'Project Invitation Declined',
        message: `${responder.full_name} ${action === 'accept' ? 'accepted' : 'declined'} your invitation to join "${project.title}".`,
        relatedId: project.id,
        link: '/projects.html'
      });

      if (action === 'accept') {
        const otherMembers = db.prepare(
          'SELECT user_id FROM project_members WHERE project_id = ? AND user_id NOT IN (?, ?)'
        ).all(project.id, userId, invite.inviter_id);

        for (const m of otherMembers) {
          createNotification(io, {
            userId: m.user_id,
            type: 'team_update',
            title: 'New Team Member Joined',
            message: `${responder.full_name} joined the project team "${project.title}".`,
            relatedId: project.id,
            link: '/projects.html'
          });
        }
      }
    } else {
      createNotification(io, {
        userId: invite.inviter_id,
        type: 'invitation_response',
        title: action === 'accept' ? 'Collaboration Request Accepted' : 'Collaboration Request Declined',
        message: `${responder.full_name} ${action === 'accept' ? 'accepted' : 'declined'} your collaboration request.`,
        relatedId: conversationId || invitationId,
        link: action === 'accept' ? '/messages.html' : '/developers.html'
      });
    }

    return res.json({
      message: `Invitation ${newStatus.toLowerCase()}.`,
      status: newStatus,
      conversationId
    });
  } catch (err) {
    console.error('Respond invitation error:', err);
    return res.status(500).json({ error: 'Failed to process invitation response.' });
  }
});

// DELETE /api/projects/invitations/:invitationId - cancel a pending outgoing invitation
router.delete('/invitations/:invitationId', requireAuthApi, (req, res) => {
  const invitationId = Number(req.params.invitationId);
  const userId = Number(req.session.userId);

  const invite = db.prepare('SELECT * FROM project_invitations WHERE id = ?').get(invitationId);
  if (!invite) {
    return res.status(404).json({ error: 'Invitation not found.' });
  }
  if (Number(invite.inviter_id) !== userId) {
    return res.status(403).json({ error: 'Only the sender can cancel an invitation.' });
  }
  if (invite.status !== 'Pending') {
    return res.status(400).json({ error: 'Only pending invitations can be cancelled.' });
  }

  db.prepare('DELETE FROM project_invitations WHERE id = ?').run(invitationId);
  return res.json({ message: 'Invitation cancelled.' });
});

// DELETE /api/projects/:id/members/:userId - remove a team member (creator only)
router.delete('/:id/members/:userId', requireAuthApi, (req, res) => {
  const projectId = Number(req.params.id);
  const targetUserId = Number(req.params.userId);
  const currentUserId = Number(req.session.userId);

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  if (Number(project.creator_id) !== currentUserId) {
    return res.status(403).json({ error: 'Only the project creator can manage team members.' });
  }
  if (targetUserId === currentUserId) {
    return res.status(400).json({ error: 'Project creator cannot be removed from the team.' });
  }

  const deleted = db.prepare(
    'DELETE FROM project_members WHERE project_id = ? AND user_id = ?'
  ).run(projectId, targetUserId);

  if (deleted.changes === 0) {
    return res.status(404).json({ error: 'Member not found in this project.' });
  }

  // Also remove from project group chat
  const groupConv = db.prepare("SELECT id FROM conversations WHERE project_id = ? AND type = 'group'").get(projectId);
  if (groupConv) {
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(groupConv.id, targetUserId);
  }

  const io = req.app.get('io');
  createNotification(io, {
    userId: targetUserId,
    type: 'team_update',
    title: 'Team Membership Updated',
    message: `You were removed from the project team "${project.title}".`,
    relatedId: projectId,
    link: '/projects.html'
  });

  return res.json({ message: 'Team member removed.' });
});

// DELETE /api/projects/:id - delete project (creator only)
router.delete('/:id', requireAuthApi, (req, res) => {
  const projectId = Number(req.params.id);
  const userId = Number(req.session.userId);

  const project = db.prepare('SELECT id, creator_id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found.' });
  }
  if (Number(project.creator_id) !== userId) {
    return res.status(403).json({ error: 'Only the project creator can delete this project.' });
  }

  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  return res.json({ message: 'Project deleted successfully.' });
});

module.exports = router;
