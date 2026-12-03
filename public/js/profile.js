document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, statusBadgeHtml, projectStatusBadgeHtml, showToast, initAppShell } = window.DevConnect;
  await initAppShell('profile');

  async function loadProfile() {
    try {
      const { profile } = await api('/api/profile');
      renderPreview(profile);
      populateForm(profile);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderPreview(p) {
    document.getElementById('profile-avatar-preview').innerHTML = renderAvatar(p, 'avatar-xl');
    document.getElementById('preview-name').textContent = p.full_name;
    document.getElementById('preview-role').textContent = `${p.job_role} · ${p.department}`;
    document.getElementById('preview-emp').textContent = `${p.employee_id} · ${p.email} · ${p.years_experience} yrs exp`;
    document.getElementById('preview-status-badge').innerHTML = statusBadgeHtml(p.availability_status);

    document.getElementById('preview-skills').innerHTML = (p.skills || []).length > 0
      ? p.skills.map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('')
      : '<span style="font-size:0.84rem;color:var(--slate-500);">No skills added yet.</span>';

    const projEl = document.getElementById('profile-projects-list');
    if (!p.projects || p.projects.length === 0) {
      projEl.innerHTML = '<div style="font-size:0.85rem;color:var(--slate-500);">Not a member of any projects yet.</div>';
    } else {
      projEl.innerHTML = p.projects.map((proj) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--slate-100);gap:8px;">
          <div>
            <div style="font-weight:600;font-size:0.88rem;">${escapeHtml(proj.title)}</div>
            <div style="font-size:0.76rem;color:var(--slate-500);">Role: ${escapeHtml(proj.role)}</div>
          </div>
          ${projectStatusBadgeHtml(proj.status)}
        </div>
      `).join('');
    }
  }

  function populateForm(p) {
    document.getElementById('prof-name').value = p.full_name || '';
    document.getElementById('prof-empid').value = p.employee_id || '';
    document.getElementById('prof-email').value = p.email || '';
    document.getElementById('prof-exp').value = p.years_experience ?? 0;
    document.getElementById('prof-role').value = p.job_role || '';

    const deptSelect = document.getElementById('prof-dept');
    if (![...deptSelect.options].some((o) => o.value === p.department)) {
      const opt = document.createElement('option');
      opt.value = p.department;
      opt.textContent = p.department;
      deptSelect.appendChild(opt);
    }
    deptSelect.value = p.department || 'Platform Engineering';

    document.getElementById('prof-avatar').value = p.avatar_url || '';
    document.getElementById('prof-langs').value = p.programming_languages || '';
    document.getElementById('prof-tools').value = p.frameworks_tools || '';
    document.getElementById('prof-skills').value = (p.skills || []).join(', ');
    document.getElementById('prof-bio').value = p.bio || '';
  }

  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('prof-save-btn');
    saveBtn.disabled = true;

    try {
      const res = await api('/api/profile', {
        method: 'PUT',
        body: {
          full_name: document.getElementById('prof-name').value.trim(),
          job_role: document.getElementById('prof-role').value.trim(),
          department: document.getElementById('prof-dept').value,
          avatar_url: document.getElementById('prof-avatar').value.trim(),
          years_experience: Number(document.getElementById('prof-exp').value),
          programming_languages: document.getElementById('prof-langs').value.trim(),
          frameworks_tools: document.getElementById('prof-tools').value.trim(),
          skills: document.getElementById('prof-skills').value.trim(),
          bio: document.getElementById('prof-bio').value.trim()
        }
      });
      showToast(res.message, 'success');
      renderPreview(res.profile);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });

  await loadProfile();
});
