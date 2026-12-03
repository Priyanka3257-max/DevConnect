const bcrypt = require('bcrypt');
const { db, initDatabase, runInTransaction, upsertSkills, syncProjectGroupConversation } = require('./db');

const SAMPLE_EMPLOYEES = [
  {
    full_name: 'Aarav Sharma',
    employee_id: 'DEV-1001',
    email: 'aarav.sharma@devconnect.io',
    job_role: 'Principal Backend Engineer',
    department: 'Platform Engineering',
    years_experience: 8,
    programming_languages: 'Node.js, TypeScript, Go, SQL',
    frameworks_tools: 'Express.js, Socket.IO, SQLite, Docker, Kubernetes, Redis',
    skills: ['Node.js', 'TypeScript', 'Express.js', 'Socket.IO', 'SQLite', 'Docker', 'Kubernetes'],
    bio: 'Architecting low-latency distributed APIs, event-driven microservices, and internal developer tooling across core platform teams.',
    status: 'Available',
    available_hours: 32,
    current_commitments: 'Platform API Gateway maintenance (8 hrs/wk)'
  },
  {
    full_name: 'Maya Chen',
    employee_id: 'DEV-1002',
    email: 'maya.chen@devconnect.io',
    job_role: 'Staff Frontend Architect',
    department: 'Product Engineering',
    years_experience: 7,
    programming_languages: 'JavaScript, TypeScript, HTML5, CSS3',
    frameworks_tools: 'Web Components, Vite, WebSockets, Figma, Playwright',
    skills: ['JavaScript', 'TypeScript', 'HTML5', 'CSS3', 'WebSockets', 'Playwright', 'UI Architecture'],
    bio: 'Focused on accessible design systems, high-throughput real-time interfaces, and zero-dependency browser performance.',
    status: 'Available',
    available_hours: 40,
    current_commitments: 'Available for Q4 product initiatives'
  },
  {
    full_name: 'Liam O\'Connor',
    employee_id: 'DEV-1003',
    email: 'liam.oconnor@devconnect.io',
    job_role: 'Senior DevOps & SRE',
    department: 'Cloud Infrastructure',
    years_experience: 6,
    programming_languages: 'Python, Go, Bash',
    frameworks_tools: 'Terraform, AWS, Kubernetes, GitHub Actions, Prometheus, Grafana',
    skills: ['AWS', 'Terraform', 'Kubernetes', 'Docker', 'Python', 'CI/CD', 'Prometheus'],
    bio: 'Automating zero-downtime deployment pipelines, observability stacks, and multi-region infrastructure reliability.',
    status: 'Partially Available',
    available_hours: 16,
    current_commitments: 'SOC2 Cluster Hardening (24 hrs/wk)'
  },
  {
    full_name: 'Priya Nair',
    employee_id: 'DEV-1004',
    email: 'priya.nair@devconnect.io',
    job_role: 'Senior Full-Stack Developer',
    department: 'Product Engineering',
    years_experience: 5,
    programming_languages: 'JavaScript, Python, SQL',
    frameworks_tools: 'Node.js, Express.js, PostgreSQL, SQLite, REST APIs, Jest',
    skills: ['Node.js', 'Express.js', 'JavaScript', 'Python', 'PostgreSQL', 'SQLite', 'REST APIs'],
    bio: 'Building end-to-end collaborative workflows, clean relational data models, and automated integration test suites.',
    status: 'Busy',
    available_hours: 8,
    current_commitments: 'Billing Ledger v3 Migration (32 hrs/wk)'
  },
  {
    full_name: 'Marcus Vance',
    employee_id: 'DEV-1005',
    email: 'marcus.vance@devconnect.io',
    job_role: 'Machine Learning Engineer',
    department: 'AI & Data',
    years_experience: 4,
    programming_languages: 'Python, SQL, C++',
    frameworks_tools: 'PyTorch, FastAPI, DuckDB, Apache Airflow, Docker',
    skills: ['Python', 'PyTorch', 'FastAPI', 'SQL', 'Docker', 'Data Pipelines'],
    bio: 'Designing semantic code search indexes, internal developer copilots, and scalable feature pipelines.',
    status: 'Available',
    available_hours: 35,
    current_commitments: 'Weekly ML Office Hours (5 hrs/wk)'
  },
  {
    full_name: 'Sofia Rodriguez',
    employee_id: 'DEV-1006',
    email: 'sofia.rodriguez@devconnect.io',
    job_role: 'Application Security Engineer',
    department: 'Security & Compliance',
    years_experience: 6,
    programming_languages: 'Go, Python, JavaScript',
    frameworks_tools: 'OAuth2, OIDC, Snyk, OWASP ZAP, HashiCorp Vault, Node.js',
    skills: ['AppSec', 'OAuth2', 'Go', 'Python', 'Node.js', 'Vault'],
    bio: 'Partnering with engineering teams on threat modeling, authentication architecture, and automated security gates.',
    status: 'Partially Available',
    available_hours: 20,
    current_commitments: 'Annual Pen-Test Remediation Review (20 hrs/wk)'
  },
  {
    full_name: 'Ethan Kim',
    employee_id: 'DEV-1007',
    email: 'ethan.kim@devconnect.io',
    job_role: 'Mobile & Cross-Platform Lead',
    department: 'Mobile Engineering',
    years_experience: 5,
    programming_languages: 'Swift, Kotlin, TypeScript',
    frameworks_tools: 'SwiftUI, Jetpack Compose, GraphQL, WebSockets',
    skills: ['Swift', 'Kotlin', 'TypeScript', 'GraphQL', 'WebSockets'],
    bio: 'Crafting offline-first mobile applications and real-time sync engines for distributed engineering workflows.',
    status: 'Unavailable',
    available_hours: 0,
    current_commitments: 'iOS 2.0 Launch Freeze until Dec 18'
  },
  {
    full_name: 'Hannah Brooks',
    employee_id: 'DEV-1008',
    email: 'hannah.brooks@devconnect.io',
    job_role: 'QA Automation Architect',
    department: 'Quality Engineering',
    years_experience: 4,
    programming_languages: 'TypeScript, JavaScript, Python',
    frameworks_tools: 'Playwright, Cypress, k6, GitHub Actions, SQLite',
    skills: ['Playwright', 'TypeScript', 'JavaScript', 'CI/CD', 'Performance Testing', 'SQLite'],
    bio: 'Building resilient end-to-end test frameworks, synthetic load tests, and release confidence dashboards.',
    status: 'Available',
    available_hours: 40,
    current_commitments: 'Open for sprint embedded QA & release automation'
  }
];

function seedDatabase(forceReset = false) {
  initDatabase();

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (!forceReset && countRow && Number(countRow.count) > 0) {
    return false;
  }

  runInTransaction(() => {
    if (forceReset) {
      db.exec(`
        DELETE FROM notifications;
        DELETE FROM messages;
        DELETE FROM conversation_members;
        DELETE FROM conversations;
        DELETE FROM project_invitations;
        DELETE FROM project_members;
        DELETE FROM project_required_skills;
        DELETE FROM projects;
        DELETE FROM user_skills;
        DELETE FROM skills;
        DELETE FROM availability;
        DELETE FROM developer_profiles;
        DELETE FROM users;
      `);
    }

    const passwordHash = bcrypt.hashSync('DevPass123!', 10);
    const insertUser = db.prepare(
      `INSERT INTO users (full_name, employee_id, email, password_hash, job_role, department)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertProfile = db.prepare(
      `INSERT INTO developer_profiles (user_id, avatar_url, years_experience, programming_languages, frameworks_tools, bio)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const insertAvail = db.prepare(
      `INSERT INTO availability (user_id, status, available_hours, current_commitments, updated_at)
       VALUES (?, ?, ?, ?, datetime('now', ?))`
    );
    const insertUserSkill = db.prepare(
      `INSERT OR IGNORE INTO user_skills (user_id, skill_id, proficiency) VALUES (?, ?, ?)`
    );

    const userIds = {};
    SAMPLE_EMPLOYEES.forEach((emp, idx) => {
      const info = insertUser.run(
        emp.full_name,
        emp.employee_id,
        emp.email,
        passwordHash,
        emp.job_role,
        emp.department
      );
      const userId = Number(info.lastInsertRowid);
      userIds[emp.employee_id] = userId;

      insertProfile.run(
        userId,
        '',
        emp.years_experience,
        emp.programming_languages,
        emp.frameworks_tools,
        emp.bio
      );

      insertAvail.run(
        userId,
        emp.status,
        emp.available_hours,
        emp.current_commitments,
        `-${idx * 3 + 1} hours`
      );

      const skillIds = upsertSkills(emp.skills);
      skillIds.forEach((sid, sIdx) => {
        const proficiency = sIdx < 3 ? 'Expert' : 'Advanced';
        insertUserSkill.run(userId, sid, proficiency);
      });
    });

    // Seed Projects
    const insertProject = db.prepare(
      `INSERT INTO projects (title, description, duration, required_team_size, deadline, status, creator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insertProjectSkill = db.prepare(
      'INSERT OR IGNORE INTO project_required_skills (project_id, skill_id) VALUES (?, ?)'
    );
    const insertProjectMember = db.prepare(
      'INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
    );

    const p1 = Number(insertProject.run(
      'Internal Code Search & Dependency Graph',
      'Build a fast internal semantic code search portal and service dependency visualizer across all engineering repositories.',
      '8 weeks',
      4,
      '2027-02-15',
      'Recruiting',
      userIds['DEV-1001']
    ).lastInsertRowid);

    upsertSkills(['Node.js', 'TypeScript', 'Python', 'HTML5', 'CSS3', 'Docker']).forEach((sid) => {
      insertProjectSkill.run(p1, sid);
    });
    insertProjectMember.run(p1, userIds['DEV-1001'], 'Lead');
    insertProjectMember.run(p1, userIds['DEV-1005'], 'Member');
    syncProjectGroupConversation(p1);

    const p2 = Number(insertProject.run(
      'Real-Time Deployment Telemetry Hub',
      'Unified live release dashboard streaming CI/CD pipeline stages, Canary health metrics, and rollback triggers via WebSockets.',
      '6 weeks',
      3,
      '2027-01-30',
      'In Progress',
      userIds['DEV-1002']
    ).lastInsertRowid);

    upsertSkills(['JavaScript', 'TypeScript', 'Socket.IO', 'Kubernetes', 'CI/CD', 'Playwright']).forEach((sid) => {
      insertProjectSkill.run(p2, sid);
    });
    insertProjectMember.run(p2, userIds['DEV-1002'], 'Lead');
    insertProjectMember.run(p2, userIds['DEV-1003'], 'Member');
    insertProjectMember.run(p2, userIds['DEV-1008'], 'Member');
    syncProjectGroupConversation(p2);

    const p3 = Number(insertProject.run(
      'Zero-Trust Service Auth Middleware',
      'Standardize internal mTLS and OIDC session verification across Node.js and Go microservices with automated audit trails.',
      '10 weeks',
      3,
      '2027-03-20',
      'Planning',
      userIds['DEV-1006']
    ).lastInsertRowid);

    upsertSkills(['OAuth2', 'AppSec', 'Go', 'Node.js', 'Docker']).forEach((sid) => {
      insertProjectSkill.run(p3, sid);
    });
    insertProjectMember.run(p3, userIds['DEV-1006'], 'Lead');
    syncProjectGroupConversation(p3);

    const p4 = Number(insertProject.run(
      'Automated E2E Release Gatekeeper',
      'Cross-browser regression suite and performance budget gate integrated directly into pull request checks.',
      '4 weeks',
      2,
      '2026-11-28',
      'Completed',
      userIds['DEV-1008']
    ).lastInsertRowid);

    upsertSkills(['Playwright', 'TypeScript', 'CI/CD']).forEach((sid) => {
      insertProjectSkill.run(p4, sid);
    });
    insertProjectMember.run(p4, userIds['DEV-1008'], 'Lead');
    insertProjectMember.run(p4, userIds['DEV-1002'], 'Member');
    syncProjectGroupConversation(p4);

    // Seed Project Invitations & Collaboration Requests
    const insertInvite = db.prepare(
      `INSERT INTO project_invitations (project_id, inviter_id, invitee_id, invitation_type, message, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const inv1 = Number(insertInvite.run(
      p1,
      userIds['DEV-1001'],
      userIds['DEV-1002'],
      'project',
      'Would love your frontend architecture expertise to design the dependency graph UI!',
      'Pending'
    ).lastInsertRowid);

    const inv2 = Number(insertInvite.run(
      p3,
      userIds['DEV-1006'],
      userIds['DEV-1001'],
      'project',
      'Need a Principal Backend Engineer to co-design the Node.js auth middleware adapter.',
      'Pending'
    ).lastInsertRowid);

    const inv3 = Number(insertInvite.run(
      null,
      userIds['DEV-1005'],
      userIds['DEV-1001'],
      'collaboration',
      'Hey Aarav, let us sync on indexing the new platform monorepo into the semantic search pipeline.',
      'Pending'
    ).lastInsertRowid);

    const inv4 = Number(insertInvite.run(
      p1,
      userIds['DEV-1001'],
      userIds['DEV-1008'],
      'project',
      'Looking for automated E2E coverage on the search portal once v1 endpoints land.',
      'Pending'
    ).lastInsertRowid);

    // Seed Direct Conversation between Aarav and Maya
    const dmInfo = db.prepare(
      'INSERT INTO conversations (type, title, project_id) VALUES (?, ?, ?)'
    ).run('direct', '', null);
    const dmId = Number(dmInfo.lastInsertRowid);

    const insertConvMember = db.prepare(
      'INSERT INTO conversation_members (conversation_id, user_id, last_read_at) VALUES (?, ?, ?)'
    );
    insertConvMember.run(dmId, userIds['DEV-1001'], "1970-01-01 00:00:00");
    insertConvMember.run(dmId, userIds['DEV-1002'], "1970-01-01 00:00:00");

    const insertMessage = db.prepare(
      `INSERT INTO messages (conversation_id, sender_id, content, created_at)
       VALUES (?, ?, ?, datetime('now', ?))`
    );

    insertMessage.run(dmId, userIds['DEV-1001'], 'Hi Maya! I just spun up the Code Search & Dependency Graph project. Sent you an invite to lead the UI layer.', '-45 minutes');
    insertMessage.run(dmId, userIds['DEV-1002'], 'Awesome! Checking the required skills and timeline now — the WebSocket graph streaming sounds really clean.', '-30 minutes');
    insertMessage.run(dmId, userIds['DEV-1001'], 'Great, Marcus is already onboard for the Python semantic indexing backend.', '-12 minutes');

    // Seed Group Conversation Messages for Project 1 and Project 2
    const p1Conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p1);
    if (p1Conv) {
      insertMessage.run(p1Conv.id, userIds['DEV-1001'], 'Welcome to the Internal Code Search channel! Let us outline the ingestion schema this week.', '-2 hours');
      insertMessage.run(p1Conv.id, userIds['DEV-1005'], 'Sounds good! I have a prototype AST chunker ready in Python.', '-1 hours');
    }

    const p2Conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p2);
    if (p2Conv) {
      insertMessage.run(p2Conv.id, userIds['DEV-1002'], 'Deployment Telemetry Hub sprint 2 is live. Liam, how are the Prometheus webhooks looking?', '-3 hours');
      insertMessage.run(p2Conv.id, userIds['DEV-1003'], 'Webhooks are emitting cleanly into staging. Ready for Hannah to hook up Playwright smoke checks.', '-90 minutes');
      insertMessage.run(p2Conv.id, userIds['DEV-1008'], 'On it! Writing the live stream assertions today.', '-20 minutes');
    }

    // Seed Notifications
    const insertNotif = db.prepare(
      `INSERT INTO notifications (user_id, type, title, message, related_id, link, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`
    );

    insertNotif.run(
      userIds['DEV-1001'],
      'project_invitation',
      'New Project Invitation',
      'Sofia Rodriguez invited you to join "Zero-Trust Service Auth Middleware".',
      inv2,
      '/projects.html',
      0,
      '-40 minutes'
    );
    insertNotif.run(
      userIds['DEV-1001'],
      'collaboration_request',
      'New Collaboration Request',
      'Marcus Vance sent you a collaboration request: "sync on indexing the new platform monorepo..."',
      inv3,
      '/projects.html',
      0,
      '-25 minutes'
    );
    insertNotif.run(
      userIds['DEV-1002'],
      'project_invitation',
      'New Project Invitation',
      'Aarav Sharma invited you to join "Internal Code Search & Dependency Graph".',
      inv1,
      '/projects.html',
      0,
      '-45 minutes'
    );
    insertNotif.run(
      userIds['DEV-1008'],
      'project_invitation',
      'New Project Invitation',
      'Aarav Sharma invited you to join "Internal Code Search & Dependency Graph".',
      inv4,
      '/projects.html',
      0,
      '-15 minutes'
    );
  });

  return true;
}

if (require.main === module) {
  const force = process.argv.includes('--reset');
  const seeded = seedDatabase(force);
  console.log(seeded ? 'DevConnect database initialized and seeded successfully.' : 'DevConnect database already has data. Pass --reset to re-seed.');
}

module.exports = { seedDatabase };
