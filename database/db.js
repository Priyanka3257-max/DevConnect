const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'devconnect.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

/**
 * Execute a callback inside an explicit SQLite transaction.
 * @param {Function} fn
 */
function runInTransaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // Ignore rollback error if transaction wasn't active
    }
    throw err;
  }
}

/**
 * Initialize SQLite schema from schema.sql
 */
function initDatabase() {
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schema);
}

/**
 * Upsert skill names into the skills table and return their IDs.
 * @param {string[]} skillNames
 * @param {string} defaultCategory
 * @returns {number[]}
 */
function upsertSkills(skillNames, defaultCategory = 'Technical') {
  const cleanNames = [...new Set(
    (skillNames || [])
      .map((s) => String(s).trim())
      .filter((s) => s.length > 0)
  )];

  const findStmt = db.prepare('SELECT id FROM skills WHERE LOWER(name) = LOWER(?)');
  const insertStmt = db.prepare('INSERT INTO skills (name, category) VALUES (?, ?)');

  const ids = [];
  for (const name of cleanNames) {
    const existing = findStmt.get(name);
    if (existing) {
      ids.push(Number(existing.id));
    } else {
      const info = insertStmt.run(name, defaultCategory);
      ids.push(Number(info.lastInsertRowid));
    }
  }
  return ids;
}

/**
 * Create or retrieve a group conversation for a project and ensure all project members are in it.
 * @param {number} projectId
 */
function syncProjectGroupConversation(projectId) {
  const project = db.prepare('SELECT id, title FROM projects WHERE id = ?').get(projectId);
  if (!project) return null;

  let conv = db.prepare('SELECT id FROM conversations WHERE project_id = ? AND type = ?').get(projectId, 'group');
  if (!conv) {
    const info = db.prepare(
      'INSERT INTO conversations (type, title, project_id) VALUES (?, ?, ?)'
    ).run('group', project.title, projectId);
    conv = { id: Number(info.lastInsertRowid) };
  } else {
    db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(project.title, conv.id);
  }

  const members = db.prepare('SELECT user_id FROM project_members WHERE project_id = ?').all(projectId);
  const insertMember = db.prepare(
    'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)'
  );
  for (const m of members) {
    insertMember.run(conv.id, m.user_id);
  }
  return Number(conv.id);
}

/**
 * Create a notification row and optionally emit via Socket.IO if io is passed.
 */
function createNotification(io, { userId, type, title, message, relatedId = null, link = '' }) {
  const info = db.prepare(
    `INSERT INTO notifications (user_id, type, title, message, related_id, link)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, type, title, message, relatedId ?? null, link || '');

  const notification = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(info.lastInsertRowid));
  if (io && notification) {
    const unreadRow = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0').get(userId);
    io.to(`user:${userId}`).emit('notification:new', {
      notification,
      unreadCount: unreadRow ? Number(unreadRow.count) : 0
    });
  }
  return notification;
}

module.exports = {
  db,
  initDatabase,
  runInTransaction,
  upsertSkills,
  syncProjectGroupConversation,
  createNotification
};
