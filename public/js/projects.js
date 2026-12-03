document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, statusBadgeHtml, projectStatusBadgeHtml, formatRelativeTime, showToast, initAppShell } = window.DevConnect;
  const { user, socket } = await initAppShell('projects');

  let activeTab = 'all';
  let currentProjects = [];
  let activeDetailProjectId = null;

  const projectsView = document.getElementById('projects-view');
  const invitationsView = document.getElementById('invitations-view');
  const filterRow = document.getElementById('projects-filter-row');
  const searchInput = document.getElementById('proj-search');
  const statusFilter = document.getElementById('proj-status-filter');
  const tabInviteCount = document.getElementById('tab-invite-count');

  const formModal = document.getElementById('project-form-modal');
  const detailModal = document.getElementById('project-detail-modal');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      if (activeTab === 'invitations') {
        projectsView.style.display = 'none';
        filterRow.style.display = 'none';
        invitationsView.style.display = 'block';
        loadInvitations();
      } else {
        invitationsView.style.display = 'none';
        filterRow.style.display = 'flex';
        projectsView.style.display = 'grid';
        loadProjects();
      }
    });
  });

  async function refreshInviteBadge() {
    try {
      const invData = await api('/api/projects/invitations/mine');
      const pendingCount = (invData.incoming || []).filter((i) => i.status === 'Pending').length;
      tabInviteCount.textContent = pendingCount;
      tabInviteCount.style.display = pendingCount > 0 ? 'inline-block' : 'none';
    } catch (_) {
      // Ignore
    }
  }

  async function loadProjects() {
    const query = new URLSearchParams();
    if (activeTab === 'mine') query.set('filter', 'mine');
    if (searchInput.value.trim()) query.set('search', searchInput.value.trim());
    if (statusFilter.value) query.set('status', statusFilter.value);

    try {
      const data = await api(`/api/projects?${query.toString()}`);
      currentProjects = data.projects || [];
      renderProjects(currentProjects);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderProjects(projects) {
    if (projects.length === 0) {
      projectsView.innerHTML = '<div class="card empty-state" style="grid-column:1/-1;">No projects found matching your criteria.</div>';
      return;
    }

    projectsView.innerHTML = projects.map((p) => {
      const pct = Math.min(100, Math.round((p.members_count / p.required_team_size) * 100));
      const skillsHtml = (p.required_skills || []).map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('');
      const slotsLabel = p.remaining_slots > 0
        ? `${p.remaining_slots} more member${p.remaining_slots === 1 ? '' : 's'} needed`
        : 'Team size reached';

      return `
        <article class="project-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <h3 style="margin:0;font-size:1.05rem;color:var(--navy-900);">${escapeHtml(p.title)}</h3>
              <div style="font-size:0.78rem;color:var(--slate-500);margin-top:2px;">Lead: ${escapeHtml(p.creator_name)} &bull; ${escapeHtml(p.duration)} &bull; Due ${escapeHtml(p.deadline)}</div>
            </div>
            ${projectStatusBadgeHtml(p.status)}
          </div>

          <p style="margin:0;font-size:0.87rem;color:var(--slate-600);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">
            ${escapeHtml(p.description)}
          </p>

          <div class="skill-tags">${skillsHtml}</div>

          <div>
            <div style="display:flex;justify-content:space-between;font-size:0.8rem;font-weight:600;color:var(--navy-800);">
              <span>Team: ${p.members_count} / ${p.required_team_size}</span>
              <span style="color:${p.remaining_slots > 0 ? 'var(--blue-600)' : 'var(--emerald-600)'};">${slotsLabel}</span>
            </div>
            <div class="project-progress-bar">
              <div class="project-progress-fill" style="width:${pct}%;"></div>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:8px;border-top:1px solid var(--slate-100);flex-wrap:wrap;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-primary btn-sm open-detail-btn" data-id="${p.id}">
                ${p.is_creator ? 'Manage Team' : 'View & Team'}
              </button>
              ${p.is_member && p.conversation_id ? `<a href="/messages.html?conversationId=${p.conversation_id}" class="btn btn-secondary btn-sm">Team Chat</a>` : ''}
            </div>
            ${p.my_pending_invitation ? `<span class="badge badge-amber">Invited</span>` : ''}
          </div>
        </article>
      `;
    }).join('');

    projectsView.querySelectorAll('.open-detail-btn').forEach((btn) => {
      btn.addEventListener('click', () => openProjectDetail(btn.dataset.id));
    });
  }

  async function loadInvitations() {
    try {
      const data = await api('/api/projects/invitations/mine');
      const incoming = data.incoming || [];
      const outgoing = data.outgoing || [];

      const renderStatusBadge = (s) => {
        if (s === 'Accepted') return '<span class="badge badge-green">Accepted</span>';
        if (s === 'Rejected') return '<span class="badge status-unavailable">Declined</span>';
        return '<span class="badge badge-amber">Pending</span>';
      };

      invitationsView.innerHTML = `
        <div class="dashboard-grid">
          <section class="card col-span-6">
            <div class="card-header"><h2 class="card-title">Incoming Invitations &amp; Requests</h2></div>
            ${incoming.length === 0 ? '<div class="empty-state">No incoming invitations yet.</div>' : incoming.map((inv) => `
              <div style="padding:12px 0;border-bottom:1px solid var(--slate-100);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                  <span class="badge badge-blue">${inv.project_id ? `Project: ${escapeHtml(inv.project_title)}` : 'Collaboration Request'}</span>
                  ${renderStatusBadge(inv.status)}
                </div>
                <div style="font-weight:600;font-size:0.9rem;">From ${escapeHtml(inv.inviter_name)} <span style="font-weight:400;color:var(--slate-500);">(${escapeHtml(inv.inviter_role)})</span></div>
                <div style="font-size:0.84rem;color:var(--slate-600);margin:4px 0 8px;">${escapeHtml(inv.message)}</div>
                ${inv.status === 'Pending' ? `
                  <div style="display:flex;gap:8px;">
                    <button class="btn btn-success btn-sm inv-act-btn" data-id="${inv.id}" data-action="accept">Accept &amp; Join</button>
                    <button class="btn btn-secondary btn-sm inv-act-btn" data-id="${inv.id}" data-action="reject">Decline</button>
                  </div>
                ` : `<span style="font-size:0.76rem;color:var(--slate-400);">${formatRelativeTime(inv.responded_at || inv.created_at)}</span>`}
              </div>
            `).join('')}
          </section>

          <section class="card col-span-6">
            <div class="card-header"><h2 class="card-title">Sent Invitations &amp; Requests</h2></div>
            ${outgoing.length === 0 ? '<div class="empty-state">You have not sent any invitations yet.</div>' : outgoing.map((inv) => `
              <div style="padding:12px 0;border-bottom:1px solid var(--slate-100);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                  <span class="badge badge-slate">${inv.project_id ? `Project: ${escapeHtml(inv.project_title)}` : 'Collaboration Request'}</span>
                  ${renderStatusBadge(inv.status)}
                </div>
                <div style="font-weight:600;font-size:0.9rem;">To ${escapeHtml(inv.invitee_name)} <span style="font-weight:400;color:var(--slate-500);">(${escapeHtml(inv.invitee_role)})</span></div>
                <div style="font-size:0.84rem;color:var(--slate-600);margin:4px 0 6px;">${escapeHtml(inv.message)}</div>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-size:0.76rem;color:var(--slate-400);">Sent ${formatRelativeTime(inv.created_at)}</span>
                  ${inv.status === 'Pending' ? `<button class="btn btn-ghost btn-sm cancel-inv-btn" data-id="${inv.id}">Cancel Invite</button>` : ''}
                </div>
              </div>
            `).join('')}
          </section>
        </div>
      `;

      invitationsView.querySelectorAll('.inv-act-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/invitations/${btn.dataset.id}/respond`, {
              method: 'POST',
              body: { action: btn.dataset.action }
            });
            showToast(res.message, 'success');
            await loadInvitations();
            await refreshInviteBadge();
            window.DevConnect.refreshBadges();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

      invitationsView.querySelectorAll('.cancel-inv-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/invitations/${btn.dataset.id}`, { method: 'DELETE' });
            showToast(res.message, 'info');
            await loadInvitations();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openProjectForm(project = null) {
    document.getElementById('pf-id').value = project ? project.id : '';
    document.getElementById('pf-modal-title').textContent = project ? `Edit: ${project.title}` : 'Create New Project';
    document.getElementById('pf-submit').textContent = project ? 'Save Changes' : 'Create Project';

    document.getElementById('pf-title').value = project ? project.title : '';
    document.getElementById('pf-desc').value = project ? project.description : '';
    document.getElementById('pf-skills').value = project ? (project.required_skills || []).join(', ') : '';
    document.getElementById('pf-duration').value = project ? project.duration : '';
    document.getElementById('pf-team-size').value = project ? project.required_team_size : 4;
    document.getElementById('pf-deadline').value = project ? project.deadline : '';
    document.getElementById('pf-status').value = project ? project.status : 'Planning';

    formModal.classList.add('open');
  }

  document.getElementById('open-create-project-btn').addEventListener('click', () => openProjectForm(null));
  document.getElementById('pf-close').addEventListener('click', () => formModal.classList.remove('open'));
  document.getElementById('pf-cancel').addEventListener('click', () => formModal.classList.remove('open'));

  document.getElementById('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('pf-id').value;
    const payload = {
      title: document.getElementById('pf-title').value.trim(),
      description: document.getElementById('pf-desc').value.trim(),
      required_skills: document.getElementById('pf-skills').value.trim(),
      duration: document.getElementById('pf-duration').value.trim(),
      required_team_size: Number(document.getElementById('pf-team-size').value),
      deadline: document.getElementById('pf-deadline').value,
      status: document.getElementById('pf-status').value
    };

    const submitBtn = document.getElementById('pf-submit');
    submitBtn.disabled = true;

    try {
      const res = id
        ? await api(`/api/projects/${id}`, { method: 'PUT', body: payload })
        : await api('/api/projects', { method: 'POST', body: payload });
      showToast(res.message, 'success');
      formModal.classList.remove('open');
      await loadProjects();
      if (id && Number(activeDetailProjectId) === Number(id)) {
        openProjectDetail(id);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('pd-close').addEventListener('click', () => {
    detailModal.classList.remove('open');
    activeDetailProjectId = null;
  });

  async function openProjectDetail(projectId) {
    activeDetailProjectId = projectId;
    try {
      const { project, candidates } = await api(`/api/projects/${projectId}`);
      document.getElementById('pd-title').textContent = project.title;

      const membersHtml = (project.members || []).map((m) => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--slate-100);gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${renderAvatar(m, 'avatar-sm')}
            <div>
              <div style="font-weight:600;font-size:0.88rem;">${escapeHtml(m.full_name)} <span class="badge badge-slate">${escapeHtml(m.role)}</span></div>
              <div style="font-size:0.78rem;color:var(--slate-500);">${escapeHtml(m.job_role)} &bull; ${escapeHtml(m.department)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            ${statusBadgeHtml(m.availability_status)}
            ${project.is_creator && Number(m.id) !== Number(user.id)
              ? `<button type="button" class="btn btn-ghost btn-sm remove-member-btn" data-user-id="${m.id}" style="color:var(--rose-600);">Remove</button>`
              : ''}
          </div>
        </div>
      `).join('');

      let creatorInviteHtml = '';
      if (project.is_creator) {
        const pendingHtml = (project.pending_invitations || []).length > 0
          ? `<div style="margin-bottom:16px;">
              <div class="form-label">Pending Invitations (${project.pending_invitations.length})</div>
              ${project.pending_invitations.map((inv) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;background:var(--slate-50);border-radius:6px;margin-bottom:6px;font-size:0.84rem;">
                  <span><strong>${escapeHtml(inv.invitee_name)}</strong> (${escapeHtml(inv.invitee_role)}) &bull; ${statusBadgeHtml(inv.invitee_availability)}</span>
                  <button type="button" class="btn btn-ghost btn-sm pd-cancel-inv-btn" data-id="${inv.id}">Cancel</button>
                </div>
              `).join('')}
            </div>`
          : '';

        const candidatesHtml = (candidates || []).map((c) => {
          const isUnavail = c.availability_status === 'Unavailable';
          const btnDisabled = isUnavail || c.already_invited;
          const btnLabel = c.already_invited ? 'Invited' : (isUnavail ? 'Unavailable' : 'Invite to Team');
          const matchedTags = (c.skills || []).slice(0, 5).map((s) => {
            const isMatch = (c.matched_skills || []).includes(s);
            return `<span class="skill-tag ${isMatch ? 'matched' : ''}">${escapeHtml(s)}</span>`;
          }).join('');

          return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px;border:1px solid var(--slate-200);border-radius:8px;margin-bottom:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:220px;">
                ${renderAvatar(c, 'avatar-sm')}
                <div>
                  <div style="font-weight:600;font-size:0.88rem;">
                    ${escapeHtml(c.full_name)}
                    ${c.match_count > 0 ? `<span class="badge badge-blue" style="margin-left:4px;">${c.match_count} skill match${c.match_count > 1 ? 'es' : ''}</span>` : ''}
                  </div>
                  <div style="font-size:0.78rem;color:var(--slate-500);">${escapeHtml(c.job_role)} &bull; ${c.available_hours ?? 0} hrs/wk</div>
                  <div class="skill-tags" style="margin-top:4px;">${matchedTags}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                ${statusBadgeHtml(c.availability_status)}
                <button type="button" class="btn btn-primary btn-sm pd-invite-btn" data-user-id="${c.id}" ${btnDisabled ? 'disabled' : ''}>${btnLabel}</button>
              </div>
            </div>
          `;
        }).join('');

        creatorInviteHtml = `
          ${pendingHtml}
          <div style="margin-top:16px;">
            <div class="form-label">Find &amp; Invite Skill-Matched Developers</div>
            <p class="form-hint" style="margin:0 0 10px;">Developers must accept an invitation before joining the project team. Unavailable developers cannot be invited.</p>
            <div>${candidatesHtml || '<div class="empty-state">All developers are already in this team.</div>'}</div>
          </div>
        `;
      }

      const inviteBanner = project.my_pending_invitation
        ? `<div style="padding:12px 14px;background:var(--blue-50);border:1px solid var(--blue-100);border-radius:8px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <div>
              <strong style="color:var(--blue-700);">You are invited to join this project!</strong>
              <div style="font-size:0.84rem;color:var(--slate-700);">${escapeHtml(project.my_pending_invitation.message)}</div>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn btn-success btn-sm pd-respond-btn" data-id="${project.my_pending_invitation.id}" data-action="accept">Accept</button>
              <button type="button" class="btn btn-secondary btn-sm pd-respond-btn" data-id="${project.my_pending_invitation.id}" data-action="reject">Decline</button>
            </div>
          </div>`
        : '';

      document.getElementById('pd-body').innerHTML = `
        ${inviteBanner}
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
          ${projectStatusBadgeHtml(project.status)}
          <span class="badge badge-slate">Duration: ${escapeHtml(project.duration)}</span>
          <span class="badge badge-slate">Deadline: ${escapeHtml(project.deadline)}</span>
          <span class="badge ${project.remaining_slots > 0 ? 'badge-blue' : 'badge-green'}">
            ${project.members_count}/${project.required_team_size} Members (${project.remaining_slots} needed)
          </span>
        </div>

        <p style="margin:0 0 14px;font-size:0.92rem;color:var(--slate-700);">${escapeHtml(project.description)}</p>

        <div style="margin-bottom:16px;">
          <div class="form-label">Required Technical Skills</div>
          <div class="skill-tags">${(project.required_skills || []).map((s) => `<span class="skill-tag matched">${escapeHtml(s)}</span>`).join('')}</div>
        </div>

        <div style="margin-bottom:16px;">
          <div class="form-label">Accepted Team Members (${project.members_count})</div>
          ${membersHtml}
        </div>

        ${creatorInviteHtml}
      `;

      const footer = document.getElementById('pd-footer');
      const actions = [];
      if (project.is_member && project.conversation_id) {
        actions.push(`<a href="/messages.html?conversationId=${project.conversation_id}" class="btn btn-secondary">Open Team Chat</a>`);
      }
      if (project.is_creator) {
        actions.push(`<button type="button" class="btn btn-secondary" id="pd-edit-btn">Edit Project / Status</button>`);
        actions.push(`<button type="button" class="btn btn-danger" id="pd-delete-btn">Delete Project</button>`);
      }
      footer.innerHTML = actions.join('') || '<button type="button" class="btn btn-secondary" id="pd-ok-btn">Close</button>';

      if (document.getElementById('pd-ok-btn')) {
        document.getElementById('pd-ok-btn').addEventListener('click', () => detailModal.classList.remove('open'));
      }
      if (document.getElementById('pd-edit-btn')) {
        document.getElementById('pd-edit-btn').addEventListener('click', () => {
          detailModal.classList.remove('open');
          openProjectForm(project);
        });
      }
      if (document.getElementById('pd-delete-btn')) {
        document.getElementById('pd-delete-btn').addEventListener('click', async () => {
          if (!confirm(`Delete project "${project.title}"? This will also remove its team chat.`)) return;
          try {
            const res = await api(`/api/projects/${project.id}`, { method: 'DELETE' });
            showToast(res.message, 'info');
            detailModal.classList.remove('open');
            loadProjects();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      }

      document.querySelectorAll('.pd-invite-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/${project.id}/invite`, {
              method: 'POST',
              body: { inviteeId: Number(btn.dataset.userId) }
            });
            showToast(res.message, 'success');
            await openProjectDetail(project.id);
            await loadProjects();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

      document.querySelectorAll('.pd-cancel-inv-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/invitations/${btn.dataset.id}`, { method: 'DELETE' });
            showToast(res.message, 'info');
            await openProjectDetail(project.id);
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });

      document.querySelectorAll('.remove-member-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/${project.id}/members/${btn.dataset.userId}`, { method: 'DELETE' });
            showToast(res.message, 'info');
            await openProjectDetail(project.id);
            await loadProjects();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

      document.querySelectorAll('.pd-respond-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            const res = await api(`/api/projects/invitations/${btn.dataset.id}/respond`, {
              method: 'POST',
              body: { action: btn.dataset.action }
            });
            showToast(res.message, 'success');
            await openProjectDetail(project.id);
            await loadProjects();
            await refreshInviteBadge();
            window.DevConnect.refreshBadges();
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false;
          }
        });
      });

      detailModal.classList.add('open');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  let searchTimer;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadProjects, 220);
  });
  statusFilter.addEventListener('change', loadProjects);

  if (socket) {
    socket.on('availability:updated', () => {
      if (activeDetailProjectId) openProjectDetail(activeDetailProjectId);
    });
    socket.on('notification:new', () => {
      refreshInviteBadge();
      if (activeTab === 'invitations') loadInvitations();
      else loadProjects();
    });
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get('new') === '1') {
    openProjectForm(null);
  }

  await Promise.all([loadProjects(), refreshInviteBadge()]);
});
