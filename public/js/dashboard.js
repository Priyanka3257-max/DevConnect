document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, projectStatusBadgeHtml, formatRelativeTime, showToast, initAppShell } = window.DevConnect;

  const { user, socket } = await initAppShell('dashboard');
  document.getElementById('welcome-heading').textContent = `Welcome back, ${user.full_name.split(' ')[0]}`;
  document.getElementById('welcome-subtitle').textContent =
    `${user.job_role} · ${user.department} · Employee ID: ${user.employee_id}`;

  async function loadDashboard() {
    try {
      const data = await api('/api/dashboard');
      const s = data.stats;

      document.getElementById('stat-total').textContent = s.totalDevelopers;
      document.getElementById('stat-available').textContent = s.availableDevelopers;
      document.getElementById('stat-partial-meta').textContent =
        `${s.partiallyAvailableDevelopers} partially available`;
      document.getElementById('stat-busy').textContent = s.busyDevelopers;
      document.getElementById('stat-unavail-meta').textContent =
        `${s.unavailableDevelopers} unavailable`;
      document.getElementById('stat-projects').textContent = s.activeProjectsCount;
      document.getElementById('stat-invites').textContent = s.pendingInvitationsCount;

      renderPendingInvitations(data.pendingInvitations);
      renderRecentConversations(data.recentConversations);
      renderMyProjects(data.myProjects);
      renderRecentNotifications(data.recentNotifications);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderPendingInvitations(invites) {
    const el = document.getElementById('pending-invitations-list');
    if (!invites || invites.length === 0) {
      el.innerHTML = '<div class="empty-state">No pending project invitations or collaboration requests.</div>';
      return;
    }

    el.innerHTML = invites.map((inv) => {
      const typeLabel = inv.project_id
        ? `<span class="badge badge-blue">Project Invite: ${escapeHtml(inv.project_title)}</span>`
        : `<span class="badge badge-amber">Collaboration Request</span>`;
      return `
        <div style="padding:12px 0;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div style="flex:1;min-width:220px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              ${typeLabel}
              <span style="font-size:0.78rem;color:var(--slate-400);">${formatRelativeTime(inv.created_at)}</span>
            </div>
            <div style="font-weight:600;font-size:0.92rem;">From ${escapeHtml(inv.inviter_name)} <span style="font-weight:400;color:var(--slate-500);">(${escapeHtml(inv.inviter_role)})</span></div>
            <div style="font-size:0.85rem;color:var(--slate-600);margin-top:3px;">${escapeHtml(inv.message)}</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-success btn-sm inv-respond-btn" data-id="${inv.id}" data-action="accept">Accept</button>
            <button class="btn btn-secondary btn-sm inv-respond-btn" data-id="${inv.id}" data-action="reject">Decline</button>
          </div>
        </div>
      `;
    }).join('');

    el.querySelectorAll('.inv-respond-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await api(`/api/projects/invitations/${btn.dataset.id}/respond`, {
            method: 'POST',
            body: { action: btn.dataset.action }
          });
          showToast(res.message, 'success');
          await loadDashboard();
          window.DevConnect.refreshBadges();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  function renderRecentConversations(convs) {
    const el = document.getElementById('recent-conversations-list');
    if (!convs || convs.length === 0) {
      el.innerHTML = '<div class="empty-state">No conversations yet. Start chatting with a developer!</div>';
      return;
    }

    el.innerHTML = convs.map((c) => {
      const preview = c.last_message
        ? `${escapeHtml(c.last_message.sender_name.split(' ')[0])}: ${escapeHtml(c.last_message.content)}`
        : 'No messages yet';
      const avatarUser = c.type === 'direct' && c.other_user
        ? c.other_user
        : { full_name: c.display_title, is_online: false };
      return `
        <a href="/messages.html?conversationId=${c.id}" style="display:flex;align-items:center;gap:12px;padding:10px 6px;border-bottom:1px solid var(--slate-100);color:inherit;text-decoration:none;">
          ${renderAvatar(avatarUser, 'avatar-sm', c.type === 'direct')}
          <div style="flex:1;min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span style="font-weight:600;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(c.display_title)}</span>
              ${c.unread_count > 0 ? `<span class="badge badge-blue">${c.unread_count} new</span>` : `<span style="font-size:0.75rem;color:var(--slate-400);">${c.last_message ? formatRelativeTime(c.last_message.created_at) : ''}</span>`}
            </div>
            <div style="font-size:0.8rem;color:var(--slate-500);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${preview}</div>
          </div>
        </a>
      `;
    }).join('');
  }

  function renderMyProjects(projects) {
    const el = document.getElementById('my-projects-list');
    if (!projects || projects.length === 0) {
      el.innerHTML = '<div class="empty-state">You have not joined any projects yet.</div>';
      return;
    }

    el.innerHTML = projects.map((p) => `
      <div style="padding:11px 0;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div>
          <div style="font-weight:600;font-size:0.92rem;">${escapeHtml(p.title)}</div>
          <div style="font-size:0.8rem;color:var(--slate-500);">Role: ${escapeHtml(p.role)} &bull; Team: ${p.members_count}/${p.required_team_size} &bull; Due ${escapeHtml(p.deadline)}</div>
        </div>
        ${projectStatusBadgeHtml(p.status)}
      </div>
    `).join('');
  }

  function renderRecentNotifications(notifs) {
    const el = document.getElementById('recent-notifications-list');
    if (!notifs || notifs.length === 0) {
      el.innerHTML = '<div class="empty-state">All caught up! No notifications.</div>';
      return;
    }

    el.innerHTML = notifs.map((n) => `
      <div style="padding:10px 0;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;gap:10px;align-items:flex-start;opacity:${n.is_read ? '0.72' : '1'};">
        <div>
          <div style="font-weight:${n.is_read ? '500' : '700'};font-size:0.88rem;">
            ${!n.is_read ? '<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--blue-600);margin-right:6px;"></span>' : ''}
            ${escapeHtml(n.title)}
          </div>
          <div style="font-size:0.82rem;color:var(--slate-600);">${escapeHtml(n.message)}</div>
        </div>
        <span style="font-size:0.74rem;color:var(--slate-400);white-space:nowrap;">${formatRelativeTime(n.created_at)}</span>
      </div>
    `).join('');
  }

  if (socket) {
    socket.on('availability:updated', loadDashboard);
    socket.on('notification:new', loadDashboard);
    socket.on('chat:message', loadDashboard);
  }

  await loadDashboard();
});
