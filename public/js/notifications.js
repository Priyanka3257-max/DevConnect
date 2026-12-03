document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatRelativeTime, showToast, initAppShell } = window.DevConnect;
  const { socket } = await initAppShell('notifications');

  const container = document.getElementById('notifications-container');
  const filterSelect = document.getElementById('notif-filter');
  const markAllBtn = document.getElementById('mark-all-read-btn');

  const TYPE_LABELS = {
    project_invitation: { label: 'Project Invitation', cls: 'badge-blue' },
    collaboration_request: { label: 'Collaboration Request', cls: 'badge-amber' },
    invitation_response: { label: 'Invitation Update', cls: 'badge-green' },
    new_message: { label: 'New Message', cls: 'badge-slate' },
    team_update: { label: 'Team Update', cls: 'badge-blue' }
  };

  async function loadNotifications() {
    const unreadOnly = filterSelect.value === 'unread' ? 'true' : 'false';
    try {
      const data = await api(`/api/notifications?unreadOnly=${unreadOnly}`);
      renderNotifications(data.notifications || []);
      window.DevConnect.refreshBadges();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderNotifications(list) {
    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state">No notifications to display.</div>';
      return;
    }

    container.innerHTML = list.map((n) => {
      const meta = TYPE_LABELS[n.type] || { label: 'Notification', cls: 'badge-slate' };
      return `
        <div style="padding:14px 4px;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;background:${n.is_read ? 'transparent' : 'rgba(239,246,255,0.55)'};">
          <div style="flex:1;min-width:240px;">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
              <span class="badge ${meta.cls}">${meta.label}</span>
              ${!n.is_read ? '<span class="badge badge-blue">Unread</span>' : ''}
              <span style="font-size:0.78rem;color:var(--slate-400);">${formatRelativeTime(n.created_at)}</span>
            </div>
            <div style="font-weight:700;font-size:0.95rem;color:var(--navy-900);">${escapeHtml(n.title)}</div>
            <div style="font-size:0.88rem;color:var(--slate-600);margin-top:2px;">${escapeHtml(n.message)}</div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${n.link ? `<a href="${escapeHtml(n.link)}" class="btn btn-secondary btn-sm">Open</a>` : ''}
            ${!n.is_read ? `<button type="button" class="btn btn-primary btn-sm mark-one-btn" data-id="${n.id}">Mark Read</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.mark-one-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await api(`/api/notifications/${btn.dataset.id}/read`, { method: 'PUT' });
          await loadNotifications();
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  markAllBtn.addEventListener('click', async () => {
    markAllBtn.disabled = true;
    try {
      const res = await api('/api/notifications/read-all', { method: 'PUT' });
      showToast(res.message, 'success');
      await loadNotifications();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      markAllBtn.disabled = false;
    }
  });

  filterSelect.addEventListener('change', loadNotifications);

  if (socket) {
    socket.on('notification:new', loadNotifications);
  }

  await loadNotifications();
});
