document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, renderAvatar, formatRelativeTime, formatMessageTime, showToast, initAppShell } = window.DevConnect;
  const { user, socket } = await initAppShell('messages');

  let conversations = [];
  let activeConvId = null;
  let typingTimeout = null;
  let allDevelopers = [];

  const convListEl = document.getElementById('chat-conv-list');
  const convSearchEl = document.getElementById('chat-conv-search');
  const chatHeaderEl = document.getElementById('chat-header');
  const chatMessagesEl = document.getElementById('chat-messages');
  const chatTypingEl = document.getElementById('chat-typing');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const chatSendBtn = document.getElementById('chat-send-btn');

  const dmModal = document.getElementById('new-dm-modal');
  const dmDevSearch = document.getElementById('dm-dev-search');
  const dmDevList = document.getElementById('dm-dev-list');

  async function loadConversations() {
    try {
      const data = await api('/api/chat/conversations');
      conversations = data.conversations || [];
      renderConversationList();
      if (activeConvId) {
        const active = conversations.find((c) => Number(c.id) === Number(activeConvId));
        if (active) renderChatHeader(active);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderConversationList() {
    const filter = convSearchEl.value.trim().toLowerCase();
    const list = conversations.filter((c) =>
      c.display_title.toLowerCase().includes(filter)
    );

    if (list.length === 0) {
      convListEl.innerHTML = '<div class="empty-state">No conversations found.</div>';
      return;
    }

    convListEl.innerHTML = list.map((c) => {
      const isActive = Number(c.id) === Number(activeConvId);
      const avatarUser = c.type === 'direct' && c.other_user
        ? c.other_user
        : { full_name: c.display_title, is_online: false };
      const preview = c.last_message
        ? `${c.last_message.sender_id === user.id ? 'You: ' : ''}${c.last_message.content}`
        : (c.type === 'group' ? `${c.member_count} team members` : 'Start a conversation');
      const timeStr = c.last_message ? formatRelativeTime(c.last_message.created_at) : '';

      return `
        <button type="button" class="chat-conv-item ${isActive ? 'active' : ''}" data-conv-id="${c.id}">
          ${renderAvatar(avatarUser, 'avatar-sm', c.type === 'direct')}
          <div class="chat-conv-body">
            <div class="chat-conv-top">
              <span class="chat-conv-name">${escapeHtml(c.display_title)}</span>
              <span class="chat-conv-time">${escapeHtml(timeStr)}</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span class="chat-conv-preview">${escapeHtml(preview)}</span>
              ${c.unread_count > 0 && !isActive ? `<span class="nav-badge" style="margin-left:4px;">${c.unread_count}</span>` : ''}
            </div>
          </div>
        </button>
      `;
    }).join('');

    convListEl.querySelectorAll('.chat-conv-item').forEach((btn) => {
      btn.addEventListener('click', () => selectConversation(Number(btn.dataset.convId)));
    });
  }

  function renderChatHeader(conv) {
    if (!conv) return;
    if (conv.type === 'direct' && conv.other_user) {
      const statusText = conv.other_user.is_online ? 'Online' : 'Offline';
      chatHeaderEl.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;">
          ${renderAvatar(conv.other_user, 'avatar-sm', true)}
          <div>
            <div style="font-weight:700;font-size:1rem;">${escapeHtml(conv.other_user.full_name)}</div>
            <div style="font-size:0.78rem;color:var(--slate-500);">
              ${escapeHtml(conv.other_user.job_role)} &bull;
              <span style="color:${conv.other_user.is_online ? 'var(--emerald-600)' : 'var(--slate-500)'};font-weight:600;">${statusText}</span>
            </div>
          </div>
        </div>
        <span class="badge badge-slate">Direct Message</span>
      `;
    } else {
      const memberNames = (conv.members || []).map((m) => m.full_name.split(' ')[0]).join(', ');
      chatHeaderEl.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;">
          ${renderAvatar({ full_name: conv.display_title }, 'avatar-sm', false)}
          <div>
            <div style="font-weight:700;font-size:1rem;">${escapeHtml(conv.display_title)}</div>
            <div style="font-size:0.78rem;color:var(--slate-500);">${conv.member_count} members: ${escapeHtml(memberNames)}</div>
          </div>
        </div>
        <span class="badge badge-blue">Project Team Channel</span>
      `;
    }
  }

  function appendMessageBubble(msg) {
    const empty = chatMessagesEl.querySelector('.empty-state');
    if (empty) empty.remove();

    const isMine = Number(msg.sender_id) === Number(user.id);
    const row = document.createElement('div');
    row.className = `msg-row ${isMine ? 'mine' : 'theirs'}`;
    row.dataset.msgId = msg.id;

    row.innerHTML = `
      ${!isMine ? `<div class="msg-sender">${escapeHtml(msg.sender_name)}</div>` : ''}
      <div class="msg-bubble">${escapeHtml(msg.content)}</div>
      <div class="msg-time">${formatMessageTime(msg.created_at)}</div>
    `;
    chatMessagesEl.appendChild(row);
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  async function selectConversation(convId) {
    activeConvId = Number(convId);
    chatTypingEl.textContent = '';

    const conv = conversations.find((c) => Number(c.id) === activeConvId);
    if (conv) {
      conv.unread_count = 0;
      renderChatHeader(conv);
    }
    renderConversationList();

    chatInput.disabled = false;
    chatSendBtn.disabled = false;
    chatInput.focus();

    if (socket) {
      socket.emit('chat:join', activeConvId);
    }

    try {
      const data = await api(`/api/chat/conversations/${activeConvId}/messages`);
      chatMessagesEl.innerHTML = '';
      if (!data.messages || data.messages.length === 0) {
        chatMessagesEl.innerHTML = '<div class="empty-state" style="margin:auto;">No messages yet. Say hello to start the discussion!</div>';
      } else {
        data.messages.forEach(appendMessageBubble);
      }
      window.DevConnect.refreshBadges();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeConvId) return;
    const content = chatInput.value.trim();
    if (!content) return;

    chatInput.value = '';
    if (socket) {
      socket.emit('chat:typing', { conversationId: activeConvId, isTyping: false });
      socket.emit('chat:send', { conversationId: activeConvId, content }, (ack) => {
        if (ack && ack.error) {
          showToast(ack.error, 'error');
        }
      });
    } else {
      try {
        await api(`/api/chat/conversations/${activeConvId}/messages`, {
          method: 'POST',
          body: { content }
        });
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  chatInput.addEventListener('input', () => {
    if (!activeConvId || !socket) return;
    socket.emit('chat:typing', { conversationId: activeConvId, isTyping: true });
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      socket.emit('chat:typing', { conversationId: activeConvId, isTyping: false });
    }, 1500);
  });

  convSearchEl.addEventListener('input', renderConversationList);

  // New DM modal
  document.getElementById('new-dm-btn').addEventListener('click', async () => {
    dmModal.classList.add('open');
    dmDevSearch.value = '';
    try {
      const data = await api('/api/developers');
      allDevelopers = (data.developers || []).filter((d) => !d.is_self);
      renderDmDevList();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  document.getElementById('dm-close').addEventListener('click', () => dmModal.classList.remove('open'));
  dmDevSearch.addEventListener('input', renderDmDevList);

  function renderDmDevList() {
    const q = dmDevSearch.value.trim().toLowerCase();
    const filtered = allDevelopers.filter((d) =>
      d.full_name.toLowerCase().includes(q) ||
      d.job_role.toLowerCase().includes(q) ||
      d.department.toLowerCase().includes(q)
    );
    if (filtered.length === 0) {
      dmDevList.innerHTML = '<div class="empty-state">No developers found.</div>';
      return;
    }
    dmDevList.innerHTML = filtered.map((d) => `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 6px;border-bottom:1px solid var(--slate-100);">
        <div style="display:flex;align-items:center;gap:10px;">
          ${renderAvatar(d, 'avatar-sm', true)}
          <div>
            <div style="font-weight:600;font-size:0.9rem;">${escapeHtml(d.full_name)}</div>
            <div style="font-size:0.78rem;color:var(--slate-500);">${escapeHtml(d.job_role)} &bull; ${escapeHtml(d.department)}</div>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-sm start-dm-btn" data-id="${d.id}">Chat</button>
      </div>
    `).join('');

    dmDevList.querySelectorAll('.start-dm-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await api('/api/chat/direct', {
            method: 'POST',
            body: { targetUserId: Number(btn.dataset.id) }
          });
          dmModal.classList.remove('open');
          await loadConversations();
          await selectConversation(res.conversationId);
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
        }
      });
    });
  }

  if (socket) {
    socket.on('chat:message', (msg) => {
      if (Number(msg.conversation_id) === Number(activeConvId)) {
        if (!chatMessagesEl.querySelector(`[data-msg-id="${msg.id}"]`)) {
          appendMessageBubble(msg);
        }
        socket.emit('chat:markRead', { conversationId: activeConvId });
        window.DevConnect.refreshBadges();
      }
      loadConversations();
    });

    socket.on('chat:typing', ({ conversationId, userId: typerId, userName, isTyping }) => {
      if (Number(conversationId) === Number(activeConvId) && Number(typerId) !== Number(user.id)) {
        chatTypingEl.textContent = isTyping ? `${userName} is typing...` : '';
      }
    });

    socket.on('presence:update', () => {
      loadConversations();
    });
  }

  await loadConversations();
  const params = new URLSearchParams(window.location.search);
  const urlConvId = Number(params.get('conversationId'));
  if (urlConvId) {
    await selectConversation(urlConvId);
  } else if (conversations.length > 0) {
    await selectConversation(conversations[0].id);
  }
});
