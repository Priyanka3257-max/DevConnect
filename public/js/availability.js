document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, statusBadgeHtml, projectStatusBadgeHtml, formatRelativeTime, showToast, initAppShell } = window.DevConnect;
  const { user, socket } = await initAppShell('availability');

  const statusInput = document.getElementById('avail-status');
  const hoursInput = document.getElementById('avail-hours');
  const commitmentsInput = document.getElementById('avail-commitments');
  const lastUpdatedEl = document.getElementById('my-last-updated');
  const myCommitmentsEl = document.getElementById('my-commitments-list');

  const boardStatusFilter = document.getElementById('board-status-filter');
  const boardDeptFilter = document.getElementById('board-dept-filter');
  const tbody = document.getElementById('availability-table-body');

  async function loadDepartments() {
    const meta = await api('/api/developers/meta');
    meta.departments.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      boardDeptFilter.appendChild(opt);
    });
  }

  async function loadAvailability() {
    const query = new URLSearchParams();
    if (boardStatusFilter.value) query.set('status', boardStatusFilter.value);
    if (boardDeptFilter.value) query.set('department', boardDeptFilter.value);

    try {
      const data = await api(`/api/availability?${query.toString()}`);
      const records = data.availability || [];

      const mine = records.find((r) => r.is_self);
      if (mine) {
        statusInput.value = mine.status || 'Available';
        hoursInput.value = mine.available_hours ?? 40;
        commitmentsInput.value = mine.current_commitments || '';
        lastUpdatedEl.textContent = `Last updated: ${formatRelativeTime(mine.updated_at)}`;

        if (mine.active_projects && mine.active_projects.length > 0) {
          myCommitmentsEl.innerHTML = mine.active_projects.map((p) => `
            <div style="padding:10px 0;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <div style="font-weight:600;font-size:0.9rem;">${escapeHtml(p.title)}</div>
                <div style="font-size:0.78rem;color:var(--slate-500);">Role: ${escapeHtml(p.role)} &bull; Deadline: ${escapeHtml(p.deadline)}</div>
              </div>
              ${projectStatusBadgeHtml(p.status)}
            </div>
          `).join('');
        } else {
          myCommitmentsEl.innerHTML = '<div class="empty-state">No active project assignments right now.</div>';
        }
      }

      renderTable(records);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderTable(records) {
    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No developers match the selected filters.</td></tr>';
      return;
    }

    tbody.innerHTML = records.map((r) => {
      const projTags = (r.active_projects || []).map(
        (p) => `<span class="badge badge-slate" style="margin-right:4px;margin-top:4px;">${escapeHtml(p.title)}</span>`
      ).join('');
      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:10px;">
              ${renderAvatar(r, 'avatar-sm', true)}
              <div>
                <div style="font-weight:600;">${escapeHtml(r.full_name)} ${r.is_self ? '<span class="badge badge-blue">You</span>' : ''}</div>
                <div style="font-size:0.76rem;color:var(--slate-500);">${escapeHtml(r.employee_id)}</div>
              </div>
            </div>
          </td>
          <td>
            <div style="font-weight:500;">${escapeHtml(r.department)}</div>
            <div style="font-size:0.78rem;color:var(--slate-500);">${escapeHtml(r.job_role)}</div>
          </td>
          <td>${statusBadgeHtml(r.status)}</td>
          <td><strong>${r.available_hours}</strong> hrs/wk</td>
          <td style="max-width:300px;">
            <div style="font-size:0.84rem;color:var(--slate-700);">${escapeHtml(r.current_commitments || 'No notes')}</div>
            <div>${projTags}</div>
          </td>
          <td style="white-space:nowrap;color:var(--slate-500);font-size:0.82rem;" title="${escapeHtml(r.updated_at)}">
            ${formatRelativeTime(r.updated_at)}
          </td>
        </tr>
      `;
    }).join('');
  }

  statusInput.addEventListener('change', () => {
    if (statusInput.value === 'Unavailable') {
      hoursInput.value = 0;
    } else if (statusInput.value === 'Available' && Number(hoursInput.value) === 0) {
      hoursInput.value = 40;
    }
  });

  document.getElementById('availability-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('avail-save-btn');
    saveBtn.disabled = true;

    try {
      const res = await api('/api/availability', {
        method: 'PUT',
        body: {
          status: statusInput.value,
          available_hours: Number(hoursInput.value),
          current_commitments: commitmentsInput.value.trim()
        }
      });
      showToast(res.message, 'success');
      await loadAvailability();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  boardStatusFilter.addEventListener('change', loadAvailability);
  boardDeptFilter.addEventListener('change', loadAvailability);

  if (socket) {
    socket.on('availability:updated', (updated) => {
      if (updated && Number(updated.user_id) !== Number(user.id)) {
        showToast(`${updated.full_name} is now ${updated.status}`, 'info');
      }
      loadAvailability();
    });
    socket.on('presence:update', loadAvailability);
  }

  await loadDepartments();
  await loadAvailability();
});
