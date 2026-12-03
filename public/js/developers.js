document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, statusBadgeHtml, projectStatusBadgeHtml, showToast, initAppShell } = window.DevConnect;
  const { user, socket } = await initAppShell('developers');

  const searchInput = document.getElementById('filter-search');
  const skillSelect = document.getElementById('filter-skill');
  const deptSelect = document.getElementById('filter-dept');
  const expSelect = document.getElementById('filter-exp');
  const availSelect = document.getElementById('filter-avail');
  const grid = document.getElementById('developers-grid');
  const countEl = document.getElementById('directory-count');

  const params = new URLSearchParams(window.location.search);
  if (params.get('search')) {
    searchInput.value = params.get('search');
  }

  let myCreatedProjects = [];

  async function loadMeta() {
    const [meta, projectsRes] = await Promise.all([
      api('/api/developers/meta'),
      api('/api/projects?filter=created')
    ]);

    meta.skills.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s;
      opt.textContent = s;
      skillSelect.appendChild(opt);
    });

    meta.departments.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      deptSelect.appendChild(opt);
    });

    myCreatedProjects = (projectsRes.projects || []).filter((p) => p.status !== 'Completed');
  }

  async function loadDevelopers() {
    const query = new URLSearchParams();
    if (searchInput.value.trim()) query.set('search', searchInput.value.trim());
    if (skillSelect.value) query.set('skill', skillSelect.value);
    if (deptSelect.value) query.set('department', deptSelect.value);
    if (expSelect.value) query.set('experience', expSelect.value);
    if (availSelect.value) query.set('availability', availSelect.value);

    try {
      const data = await api(`/api/developers?${query.toString()}`);
      renderDevelopers(data.developers || []);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderDevelopers(devs) {
    countEl.textContent = `${devs.length} developer${devs.length === 1 ? '' : 's'} found`;

    if (devs.length === 0) {
      grid.innerHTML = '<div class="card empty-state" style="grid-column:1/-1;">No developers match the selected filters.</div>';
      return;
    }

    grid.innerHTML = devs.map((dev) => {
      const skillsHtml = (dev.skills || []).slice(0, 6).map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('');
      const extraCount = (dev.skills || []).length > 6 ? `<span class="skill-tag">+${dev.skills.length - 6}</span>` : '';
      const isUnavailable = dev.availability_status === 'Unavailable';

      return `
        <article class="dev-card" data-user-id="${dev.id}">
          <div class="dev-card-top">
            <div class="dev-card-identity">
              ${renderAvatar(dev, '', true)}
              <div style="min-width:0;">
                <h3 class="dev-name">${escapeHtml(dev.full_name)} ${dev.is_self ? '<span class="badge badge-slate" style="margin-left:4px;">You</span>' : ''}</h3>
                <div class="dev-meta">${escapeHtml(dev.job_role)}</div>
                <div class="dev-meta">${escapeHtml(dev.department)} &bull; ${escapeHtml(dev.employee_id)}</div>
              </div>
            </div>
            ${statusBadgeHtml(dev.availability_status)}
          </div>

          <div style="display:flex;gap:14px;font-size:0.82rem;color:var(--slate-600);">
            <span><strong>${dev.years_experience || 0} yrs</strong> experience</span>
            <span><strong>${dev.available_hours ?? 0} hrs/wk</strong> capacity</span>
            <span><strong>${dev.active_projects_count}</strong> active projects</span>
          </div>

          <p style="margin:0;font-size:0.86rem;color:var(--slate-600);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
            ${escapeHtml(dev.bio || 'No professional introduction added yet.')}
          </p>

          <div class="skill-tags">
            ${skillsHtml}${extraCount}
          </div>

          <div class="dev-card-actions">
            <button type="button" class="btn btn-secondary btn-sm view-profile-btn" data-id="${dev.id}">View Profile</button>
            ${!dev.is_self ? `
              <button type="button" class="btn btn-secondary btn-sm message-dev-btn" data-id="${dev.id}">Message</button>
              <button type="button" class="btn btn-primary btn-sm collab-dev-btn" data-id="${dev.id}" data-name="${escapeHtml(dev.full_name)}" ${isUnavailable ? 'disabled title="Developer is currently Unavailable"' : ''}>
                ${isUnavailable ? 'Unavailable' : 'Collaborate'}
              </button>
            ` : `<a href="/profile.html" class="btn btn-primary btn-sm">Edit My Profile</a>`}
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('.view-profile-btn').forEach((btn) => {
      btn.addEventListener('click', () => openProfileModal(btn.dataset.id));
    });

    grid.querySelectorAll('.message-dev-btn').forEach((btn) => {
      btn.addEventListener('click', () => startDirectChat(btn.dataset.id));
    });

    grid.querySelectorAll('.collab-dev-btn').forEach((btn) => {
      btn.addEventListener('click', () => openCollabModal(btn.dataset.id, btn.dataset.name));
    });
  }

  async function startDirectChat(targetUserId) {
    try {
      const res = await api('/api/chat/direct', {
        method: 'POST',
        body: { targetUserId: Number(targetUserId) }
      });
      window.location.href = `/messages.html?conversationId=${res.conversationId}`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const profileModal = document.getElementById('profile-modal');
  document.getElementById('pm-close').addEventListener('click', () => profileModal.classList.remove('open'));
  profileModal.addEventListener('click', (e) => {
    if (e.target === profileModal) profileModal.classList.remove('open');
  });

  async function openProfileModal(userId) {
    try {
      const { profile } = await api(`/api/profile/${userId}`);
      document.getElementById('pm-title').textContent = `${profile.full_name} (${profile.employee_id})`;

      const projectsHtml = (profile.projects || []).length > 0
        ? profile.projects.map((p) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--slate-100);">
              <div>
                <div style="font-weight:600;font-size:0.88rem;">${escapeHtml(p.title)}</div>
                <div style="font-size:0.78rem;color:var(--slate-500);">Role: ${escapeHtml(p.role)}</div>
              </div>
              ${projectStatusBadgeHtml(p.status)}
            </div>
          `).join('')
        : '<div style="font-size:0.85rem;color:var(--slate-500);">No active or past projects listed.</div>';

      document.getElementById('pm-body').innerHTML = `
        <div style="display:flex;align-items:center;gap:16px;margin-bottom:18px;flex-wrap:wrap;">
          ${renderAvatar(profile, 'avatar-lg')}
          <div style="flex:1;">
            <h4 style="margin:0;font-size:1.15rem;">${escapeHtml(profile.full_name)}</h4>
            <div style="color:var(--slate-600);font-size:0.9rem;">${escapeHtml(profile.job_role)} &bull; ${escapeHtml(profile.department)}</div>
            <div style="color:var(--slate-500);font-size:0.82rem;margin-top:2px;">${escapeHtml(profile.email)} &bull; ${profile.years_experience} years experience</div>
          </div>
          ${statusBadgeHtml(profile.availability_status)}
        </div>

        <div style="margin-bottom:14px;">
          <div class="form-label">Professional Introduction</div>
          <p style="margin:0;font-size:0.9rem;color:var(--slate-700);">${escapeHtml(profile.bio || 'No introduction provided.')}</p>
        </div>

        <div class="form-row" style="margin-bottom:14px;">
          <div>
            <div class="form-label">Programming Languages</div>
            <div style="font-size:0.88rem;color:var(--slate-700);">${escapeHtml(profile.programming_languages || 'Not specified')}</div>
          </div>
          <div>
            <div class="form-label">Frameworks &amp; Tools</div>
            <div style="font-size:0.88rem;color:var(--slate-700);">${escapeHtml(profile.frameworks_tools || 'Not specified')}</div>
          </div>
        </div>

        <div style="margin-bottom:14px;">
          <div class="form-label">Technical Skills</div>
          <div class="skill-tags">${(profile.skills || []).map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('') || '<span style="color:var(--slate-500);font-size:0.85rem;">None listed</span>'}</div>
        </div>

        <div style="margin-bottom:14px;padding:12px;background:var(--slate-50);border-radius:8px;border:1px solid var(--slate-200);">
          <div style="font-weight:600;font-size:0.85rem;margin-bottom:4px;">Availability &amp; Commitments</div>
          <div style="font-size:0.85rem;color:var(--slate-700);">Capacity: <strong>${profile.available_hours} hrs/week</strong></div>
          <div style="font-size:0.85rem;color:var(--slate-600);margin-top:2px;">Commitments: ${escapeHtml(profile.current_commitments || 'None specified')}</div>
        </div>

        <div>
          <div class="form-label">Project History</div>
          ${projectsHtml}
        </div>
      `;

      const footer = document.getElementById('pm-footer');
      if (Number(profile.id) !== Number(user.id)) {
        const disabledAttr = profile.availability_status === 'Unavailable' ? 'disabled' : '';
        footer.innerHTML = `
          <button type="button" class="btn btn-secondary" id="pm-msg-btn">Message</button>
          <button type="button" class="btn btn-primary" id="pm-collab-btn" ${disabledAttr}>
            ${profile.availability_status === 'Unavailable' ? 'Unavailable' : 'Send Collaboration Request'}
          </button>
        `;
        document.getElementById('pm-msg-btn').addEventListener('click', () => startDirectChat(profile.id));
        const collabBtn = document.getElementById('pm-collab-btn');
        if (!disabledAttr) {
          collabBtn.addEventListener('click', () => {
            profileModal.classList.remove('open');
            openCollabModal(profile.id, profile.full_name);
          });
        }
      } else {
        footer.innerHTML = `<a href="/profile.html" class="btn btn-primary">Edit My Profile</a>`;
      }

      profileModal.classList.add('open');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  const collabModal = document.getElementById('collab-modal');
  const cmProject = document.getElementById('cm-project');
  document.getElementById('cm-close').addEventListener('click', () => collabModal.classList.remove('open'));
  document.getElementById('cm-cancel').addEventListener('click', () => collabModal.classList.remove('open'));

  function openCollabModal(targetId, targetName) {
    document.getElementById('cm-target-id').value = targetId;
    document.getElementById('cm-title').textContent = `Collaborate with ${targetName}`;
    document.getElementById('cm-message').value = '';

    cmProject.innerHTML = '<option value="">Direct Collaboration Request (General)</option>';
    myCreatedProjects.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `Project Invite: ${p.title} (${p.remaining_slots} slots open)`;
      cmProject.appendChild(opt);
    });

    collabModal.classList.add('open');
  }

  document.getElementById('collab-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const targetId = document.getElementById('cm-target-id').value;
    const projectId = cmProject.value || null;
    const message = document.getElementById('cm-message').value.trim();

    if (!message) {
      showToast('Please enter a short message.', 'error');
      return;
    }

    const submitBtn = document.getElementById('cm-submit');
    submitBtn.disabled = true;

    try {
      const res = await api(`/api/developers/${targetId}/collaborate`, {
        method: 'POST',
        body: { projectId, message }
      });
      showToast(res.message, 'success');
      collabModal.classList.remove('open');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  let debounceTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadDevelopers, 220);
  });
  [skillSelect, deptSelect, expSelect, availSelect].forEach((el) => {
    el.addEventListener('change', loadDevelopers);
  });
  document.getElementById('reset-filters-btn').addEventListener('click', () => {
    searchInput.value = '';
    skillSelect.value = '';
    deptSelect.value = '';
    expSelect.value = '';
    availSelect.value = '';
    loadDevelopers();
  });

  if (socket) {
    socket.on('availability:updated', loadDevelopers);
    socket.on('presence:update', loadDevelopers);
  }

  await loadMeta();
  await loadDevelopers();
});
