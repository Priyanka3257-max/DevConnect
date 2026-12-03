/**
 * DevConnect Shared Frontend Utilities & App Shell
 */

window.DevConnect = (() => {
  let currentUser = null;
  let socket = null;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(url, options = {}) {
    const config = {
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      ...options
    };
    if (config.body && typeof config.body !== 'string') {
      config.body = JSON.stringify(config.body);
    }

    const res = await fetch(url, config);
    if (res.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/register')) {
      window.location.href = '/login.html';
      throw new Error('Authentication required');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function showToast(message, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  function getInitials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'DC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getAvatarColor(name) {
    const palette = ['#2563eb', '#0f766e', '#4338ca', '#1d4ed8', '#0369a1', '#7c3aed', '#0d9488'];
    let hash = 0;
    const str = String(name || 'dev');
    for (let i = 0; i < str.length; i++) {
      hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return palette[Math.abs(hash) % palette.length];
  }

  function renderAvatar(user, sizeClass = '', showOnline = false) {
    const name = user?.full_name || user?.sender_name || 'Developer';
    const avatarUrl = user?.avatar_url || user?.sender_avatar || '';
    const isOnline = Boolean(user?.is_online);

    const inner = avatarUrl
      ? `<img class="avatar ${sizeClass}" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';"><span class="avatar ${sizeClass}" style="display:none;background:${getAvatarColor(name)}">${escapeHtml(getInitials(name))}</span>`
      : `<span class="avatar ${sizeClass}" style="background:${getAvatarColor(name)}">${escapeHtml(getInitials(name))}</span>`;

    if (!showOnline) {
      return `<div class="avatar-wrap">${inner}</div>`;
    }
    return `<div class="avatar-wrap">${inner}<span class="online-indicator ${isOnline ? 'online' : ''}" title="${isOnline ? 'Online' : 'Offline'}"></span></div>`;
  }

  function statusBadgeHtml(status) {
    const map = {
      Available: 'status-available',
      'Partially Available': 'status-partially',
      Busy: 'status-busy',
      Unavailable: 'status-unavailable'
    };
    const cls = map[status] || 'status-available';
    return `<span class="badge ${cls}"><span class="status-dot"></span>${escapeHtml(status || 'Available')}</span>`;
  }

  function projectStatusBadgeHtml(status) {
    const map = {
      Planning: 'badge-slate',
      Recruiting: 'badge-blue',
      'In Progress': 'badge-amber',
      Completed: 'badge-green'
    };
    return `<span class="badge ${map[status] || 'badge-slate'}">${escapeHtml(status)}</span>`;
  }

  function parseSqliteDate(dateStr) {
    if (!dateStr) return null;
    const normalized = String(dateStr).includes('T')
      ? String(dateStr)
      : String(dateStr).replace(' ', 'T') + 'Z';
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatRelativeTime(dateStr) {
    const d = parseSqliteDate(dateStr);
    if (!d) return '';
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
    return d.toLocaleDateString();
  }

  function formatMessageTime(dateStr) {
    const d = parseSqliteDate(dateStr);
    if (!d) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: '/dashboard.html', icon: 'grid' },
    { id: 'developers', label: 'Find Developers', href: '/developers.html', icon: 'users' },
    { id: 'availability', label: 'Availability', href: '/availability.html', icon: 'clock' },
    { id: 'projects', label: 'Projects', href: '/projects.html', icon: 'folder' },
    { id: 'messages', label: 'Messages', href: '/messages.html', icon: 'chat', badgeId: 'nav-msg-badge' },
    { id: 'notifications', label: 'Notifications', href: '/notifications.html', icon: 'bell', badgeId: 'nav-notif-badge' },
    { id: 'profile', label: 'My Profile', href: '/profile.html', icon: 'user' }
  ];

  const ICONS = {
    grid: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>',
    users: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    clock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    folder: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    chat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    bell: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    logout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>'
  };

  function updateBadgeCounts(unreadNotifications, unreadMessages) {
    const notifNav = document.getElementById('nav-notif-badge');
    const msgNav = document.getElementById('nav-msg-badge');
    const topNotif = document.getElementById('topbar-notif-badge');

    if (notifNav && typeof unreadNotifications === 'number') {
      notifNav.textContent = unreadNotifications;
      notifNav.style.display = unreadNotifications > 0 ? 'inline-block' : 'none';
    }
    if (topNotif && typeof unreadNotifications === 'number') {
      topNotif.textContent = unreadNotifications;
      topNotif.style.display = unreadNotifications > 0 ? 'inline-block' : 'none';
    }
    if (msgNav && typeof unreadMessages === 'number') {
      msgNav.textContent = unreadMessages;
      msgNav.style.display = unreadMessages > 0 ? 'inline-block' : 'none';
    }
  }

  async function refreshBadges() {
    try {
      const data = await api('/api/auth/me');
      currentUser = data.user;
      updateBadgeCounts(currentUser.unreadNotifications, currentUser.unreadMessages);
    } catch (_) {
      // Handled by api()
    }
  }

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (_) {
      // Ignore error and redirect
    }
    window.location.href = '/login.html';
  }

  async function initAppShell(activePage) {
    const data = await api('/api/auth/me');
    currentUser = data.user;

    const existingMain = document.getElementById('page-content');
    const layout = document.createElement('div');
    layout.className = 'app-layout';

    const navHtml = NAV_ITEMS.map((item) => {
      const activeCls = item.id === activePage ? 'active' : '';
      const badgeHtml = item.badgeId
        ? `<span id="${item.badgeId}" class="nav-badge" style="display:none">0</span>`
        : '';
      return `
        <a href="${item.href}" class="nav-link ${activeCls}">
          <span class="nav-icon">${ICONS[item.icon]}</span>
          <span>${item.label}</span>
          ${badgeHtml}
        </a>
      `;
    }).join('');

    layout.innerHTML = `
      <aside class="sidebar" id="app-sidebar">
        <div class="sidebar-brand">
          <div class="brand-logo">DC</div>
          <div class="brand-text">
            <span class="brand-name">DevConnect</span>
            <span class="brand-sub">Engineering Hub</span>
          </div>
        </div>
        <nav class="sidebar-nav">
          <div class="nav-section-label">Workspace</div>
          ${navHtml}
          <div class="nav-section-label">Session</div>
          <button type="button" class="nav-link" id="sidebar-logout-btn">
            <span class="nav-icon">${ICONS.logout}</span>
            <span>Logout</span>
          </button>
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user-card">
            ${renderAvatar(currentUser, 'avatar-sm')}
            <div class="sidebar-user-info">
              <div class="sidebar-user-name">${escapeHtml(currentUser.full_name)}</div>
              <div class="sidebar-user-role">${escapeHtml(currentUser.employee_id)} &bull; ${escapeHtml(currentUser.job_role)}</div>
            </div>
          </div>
        </div>
      </aside>
      <div class="main-wrapper">
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="mobile-menu-btn" id="mobile-menu-btn" aria-label="Toggle Menu">&#9776;</button>
            <form class="topbar-search" id="topbar-search-form">
              <span class="topbar-search-icon">${ICONS.search}</span>
              <input type="search" id="topbar-search-input" placeholder="Search developers, skills, or roles..." />
            </form>
          </div>
          <div class="topbar-right">
            <a href="/availability.html" id="topbar-availability-pill" title="Manage Availability">
              ${statusBadgeHtml(currentUser.availability_status)}
            </a>
            <a href="/notifications.html" class="topbar-icon-btn" title="Notifications">
              ${ICONS.bell}
              <span id="topbar-notif-badge" class="topbar-badge" style="display:none">0</span>
            </a>
            <a href="/profile.html" title="My Profile">
              ${renderAvatar(currentUser, 'avatar-sm')}
            </a>
          </div>
        </header>
        <main class="main-content" id="main-slot"></main>
      </div>
    `;

    document.body.innerHTML = '';
    document.body.appendChild(layout);
    const mainSlot = document.getElementById('main-slot');
    if (existingMain) {
      mainSlot.appendChild(existingMain);
    }

    updateBadgeCounts(currentUser.unreadNotifications, currentUser.unreadMessages);

    document.getElementById('sidebar-logout-btn').addEventListener('click', logout);
    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('app-sidebar').classList.toggle('open');
    });

    document.getElementById('topbar-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('topbar-search-input').value.trim();
      window.location.href = q
        ? `/developers.html?search=${encodeURIComponent(q)}`
        : '/developers.html';
    });

    if (typeof window.io === 'function') {
      socket = window.io();
      socket.on('notification:new', (payload) => {
        if (payload && typeof payload.unreadCount === 'number') {
          updateBadgeCounts(payload.unreadCount, undefined);
        }
        if (payload && payload.notification && payload.notification.type !== 'new_message') {
          showToast(payload.notification.title + ': ' + payload.notification.message, 'info');
        }
        refreshBadges();
      });
      socket.on('chat:message', () => {
        refreshBadges();
      });
      socket.on('availability:updated', (updated) => {
        if (updated && Number(updated.user_id) === Number(currentUser.id)) {
          currentUser.availability_status = updated.status;
          const pill = document.getElementById('topbar-availability-pill');
          if (pill) pill.innerHTML = statusBadgeHtml(updated.status);
        }
      });
    }

    return { user: currentUser, socket };
  }

  return {
    api,
    escapeHtml,
    showToast,
    renderAvatar,
    statusBadgeHtml,
    projectStatusBadgeHtml,
    formatRelativeTime,
    formatMessageTime,
    initAppShell,
    refreshBadges,
    updateBadgeCounts,
    logout
  };
})();
