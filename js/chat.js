/**
 * PairDocs — Real-Time Side Chat & Admin Lock Enforcement
 */
(function () {
  const FALLBACK_AVATAR =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6"/></svg>'
    );

  let currentDoc = null;
  let currentUser = null;
  let currentRole = 'visitor';
  let messagesChannel = null;
  let documentChannel = null;
  let renderedMessageIds = new Set();
  let profileCache = new Map();
  let loadSeq = 0;

  function getElements() {
    return {
      sidePanel: document.getElementById('side-panel'),
      chatTabBtn: document.getElementById('tab-btn-chat'),
      chatLockBtn: document.getElementById('chat-lock-btn'),
      chatLockedBanner: document.getElementById('chat-locked-banner'),
      chatMessages: document.getElementById('chat-messages'),
      chatForm: document.getElementById('chat-form'),
      chatInput: document.getElementById('chat-input'),
      chatSendBtn: document.getElementById('chat-send-btn')
    };
  }

  function formatMessageTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function scrollToBottom() {
    const { chatMessages } = getElements();
    if (!chatMessages) return;
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function applyChatLockUI() {
    const {
      chatLockBtn,
      chatLockedBanner,
      chatInput,
      chatSendBtn
    } = getElements();

    const isLocked = Boolean(currentDoc && currentDoc.chat_locked);
    const isOwner = currentRole === 'owner';

    if (chatLockBtn) {
      chatLockBtn.classList.toggle('hidden', !isOwner);
      chatLockBtn.textContent = isLocked ? 'Unlock Chat' : 'Lock Chat';
    }

    if (chatLockedBanner) {
      chatLockedBanner.classList.toggle('hidden', !isLocked);
    }

    const disableInput = isLocked && !isOwner;
    if (chatInput) {
      chatInput.disabled = disableInput;
      if (disableInput) {
        chatInput.placeholder = 'Chat is locked by admin';
      } else if (isLocked && isOwner) {
        chatInput.placeholder = 'Chat locked (Admin can post)...';
      } else {
        chatInput.placeholder = 'Write a message...';
      }
    }

    if (chatSendBtn) {
      chatSendBtn.disabled = disableInput;
    }
  }

  function buildMessageElement(msg) {
    const profile = msg.profiles || profileCache.get(msg.user_id) || {};
    const isAdmin = Boolean(currentDoc && msg.user_id === currentDoc.owner_id);

    const item = document.createElement('div');
    item.className = isAdmin ? 'chat-message is-admin' : 'chat-message';
    item.setAttribute('data-message-id', msg.id);

    const avatar = document.createElement('img');
    avatar.className = 'user-avatar';
    avatar.referrerPolicy = 'no-referrer';
    avatar.onerror = function () {
      avatar.onerror = null;
      avatar.src = FALLBACK_AVATAR;
    };
    avatar.src = profile.avatar_url || FALLBACK_AVATAR;
    avatar.alt = profile.username ? `@${profile.username}` : 'User avatar';

    const body = document.createElement('div');
    body.className = 'chat-message-body';

    const meta = document.createElement('div');
    meta.className = 'chat-message-meta';

    const author = document.createElement('span');
    author.className = 'chat-message-author font-mono';
    author.textContent = profile.username ? `@${profile.username}` : '@user';
    meta.appendChild(author);

    if (isAdmin) {
      const adminBadge = document.createElement('span');
      adminBadge.className = 'badge badge-accent';
      adminBadge.textContent = 'Admin';
      meta.appendChild(adminBadge);
    }

    const timeEl = document.createElement('time');
    timeEl.className = 'chat-message-time';
    if (msg.created_at) {
      timeEl.dateTime = msg.created_at;
      timeEl.title = new Date(msg.created_at).toLocaleString();
    }
    timeEl.textContent = formatMessageTime(msg.created_at);
    meta.appendChild(timeEl);

    const textEl = document.createElement('p');
    textEl.className = 'chat-message-text';
    textEl.textContent = msg.content || '';

    body.appendChild(meta);
    body.appendChild(textEl);

    item.appendChild(avatar);
    item.appendChild(body);
    return item;
  }

  function appendMessage(msg) {
    const { chatMessages } = getElements();
    if (!chatMessages || !msg || !msg.id) return;
    if (renderedMessageIds.has(msg.id)) return;

    const emptyPlaceholder = chatMessages.querySelector('.chat-empty-placeholder');
    if (emptyPlaceholder) {
      emptyPlaceholder.remove();
    }

    renderedMessageIds.add(msg.id);
    chatMessages.appendChild(buildMessageElement(msg));
    scrollToBottom();
  }

  async function resolveSenderProfile(userId) {
    if (profileCache.has(userId)) {
      return profileCache.get(userId);
    }

    const client = window.supabaseClient;
    if (!client || !userId) return null;

    const { data, error } = await client
      .from('profiles')
      .select('username, avatar_url')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data) {
      profileCache.set(userId, data);
      return data;
    }

    return null;
  }

  async function loadMessages() {
    const client = window.supabaseClient;
    const { chatMessages } = getElements();
    if (!client || !currentDoc || !chatMessages) return;

    const seq = ++loadSeq;
    renderedMessageIds.clear();
    chatMessages.innerHTML = '<p class="text-xs text-muted chat-empty-placeholder">Loading messages...</p>';

    const { data, error } = await client
      .from('document_messages')
      .select('id, document_id, user_id, content, created_at, profiles (username, avatar_url)')
      .eq('document_id', currentDoc.id)
      .order('created_at', { ascending: true });

    if (seq !== loadSeq) return;

    chatMessages.innerHTML = '';

    if (error) {
      const errEl = document.createElement('p');
      errEl.className = 'text-xs text-muted chat-empty-placeholder';
      errEl.textContent = error.message || 'Unable to load chat messages.';
      chatMessages.appendChild(errEl);
      return;
    }

    const messages = data || [];
    if (messages.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'text-xs text-muted chat-empty-placeholder';
      emptyEl.textContent = 'No messages yet. Start the conversation below.';
      chatMessages.appendChild(emptyEl);
      return;
    }

    messages.forEach(function (msg) {
      if (msg.profiles && msg.user_id) {
        profileCache.set(msg.user_id, msg.profiles);
      }
      appendMessage(msg);
    });

    scrollToBottom();
  }

  async function teardownRealtime() {
    const client = window.supabaseClient;
    if (!client) return;

    if (messagesChannel) {
      await client.removeChannel(messagesChannel);
      messagesChannel = null;
    }
    if (documentChannel) {
      await client.removeChannel(documentChannel);
      documentChannel = null;
    }
  }

  async function subscribeRealtime() {
    const client = window.supabaseClient;
    if (!client || !currentDoc) return;

    await teardownRealtime();

    // Channel 1: INSERT events on document_messages
    messagesChannel = client
      .channel(`doc-messages:${currentDoc.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'document_messages',
          filter: `document_id=eq.${currentDoc.id}`
        },
        async function (payload) {
          const incoming = payload && payload.new;
          if (!incoming || !incoming.id || renderedMessageIds.has(incoming.id)) return;

          const profile = await resolveSenderProfile(incoming.user_id);
          appendMessage(Object.assign({}, incoming, { profiles: profile }));
        }
      )
      .subscribe();

    // Channel 2: UPDATE events on documents (chat_locked & content)
    documentChannel = client
      .channel(`doc-updates:${currentDoc.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'documents',
          filter: `id=eq.${currentDoc.id}`
        },
        function (payload) {
          const updated = payload && payload.new;
          if (!updated) return;

          if (typeof updated.chat_locked === 'boolean') {
            currentDoc.chat_locked = updated.chat_locked;
            applyChatLockUI();
          }

          if (
            window.PairDocsEditor &&
            typeof window.PairDocsEditor.applyRemoteUpdate === 'function'
          ) {
            window.PairDocsEditor.applyRemoteUpdate(updated);
          }
        }
      )
      .subscribe();
  }

  async function handleSendMessage(event) {
    event.preventDefault();

    const client = window.supabaseClient;
    const { chatInput, chatSendBtn } = getElements();
    if (!client || !currentDoc || !currentUser || !chatInput) return;

    const isMember = currentRole === 'owner' || currentRole === 'collaborator';
    if (!isMember) return;
    if (currentDoc.chat_locked && currentRole !== 'owner') return;

    const text = chatInput.value.trim();
    if (!text) return;

    chatInput.disabled = true;
    if (chatSendBtn) chatSendBtn.disabled = true;

    const { data: inserted, error } = await client
      .from('document_messages')
      .insert({
        document_id: currentDoc.id,
        user_id: currentUser.id,
        content: text
      })
      .select('id, document_id, user_id, content, created_at, profiles (username, avatar_url)')
      .single();

    applyChatLockUI();

    if (error) {
      chatInput.focus();
      if (typeof window.showToast === 'function') {
        window.showToast(error.message || 'Failed to send message.', 'error');
      }
      return;
    }

    chatInput.value = '';
    if (inserted) {
      if (inserted.profiles && inserted.user_id) {
        profileCache.set(inserted.user_id, inserted.profiles);
      }
      appendMessage(inserted);
    }
    chatInput.focus();
  }

  async function handleToggleLock() {
    const client = window.supabaseClient;
    const { chatLockBtn } = getElements();
    if (!client || !currentDoc || currentRole !== 'owner' || !chatLockBtn) return;

    const nextLocked = !Boolean(currentDoc.chat_locked);
    chatLockBtn.disabled = true;

    const { error } = await client
      .from('documents')
      .update({
        chat_locked: nextLocked,
        updated_at: new Date().toISOString()
      })
      .eq('id', currentDoc.id)
      .eq('owner_id', currentUser.id);

    chatLockBtn.disabled = false;

    if (error) {
      if (typeof window.showToast === 'function') {
        window.showToast(error.message || 'Failed to update chat lock.', 'error');
      }
      return;
    }

    currentDoc.chat_locked = nextLocked;
    applyChatLockUI();
    if (typeof window.showToast === 'function') {
      window.showToast(nextLocked ? 'Chat locked by admin' : 'Chat unlocked', 'info');
    }
  }

  async function handleRoleResolved(context) {
    const { chatTabBtn } = getElements();
    if (!context || !context.doc) return;

    currentDoc = context.doc;
    currentUser = context.user || null;
    currentRole = context.role || 'visitor';

    const isMember = currentRole === 'owner' || currentRole === 'collaborator';

    if (chatTabBtn) {
      chatTabBtn.classList.toggle('hidden', !isMember);
    }

    if (!isMember) {
      if (window.PairDocsUI && typeof window.PairDocsUI.switchTab === 'function') {
        window.PairDocsUI.switchTab('markdown');
      }
      await teardownRealtime();
      return;
    }

    if (
      window.innerWidth > 1024 &&
      !document.body.classList.contains('is-public-readonly') &&
      window.PairDocsUI &&
      typeof window.PairDocsUI.openPanel === 'function'
    ) {
      window.PairDocsUI.openPanel('chat');
    }

    applyChatLockUI();
    await loadMessages();
    await subscribeRealtime();
  }

  function initChat() {
    const { chatLockBtn, chatForm } = getElements();

    window.PairDocsChat = {
      scrollToBottom: scrollToBottom
    };

    if (chatLockBtn) {
      chatLockBtn.addEventListener('click', handleToggleLock);
    }

    if (chatForm) {
      chatForm.addEventListener('submit', handleSendMessage);
    }

    if (window.pairdocsRoleContext) {
      handleRoleResolved(window.pairdocsRoleContext);
    }
  }

  window.addEventListener('pairdocs:role-resolved', function (event) {
    handleRoleResolved(event.detail);
  });

  window.addEventListener('pairdocs:signed-out', function () {
    teardownRealtime();
  });

  window.addEventListener('beforeunload', function () {
    teardownRealtime();
  });

  document.addEventListener('DOMContentLoaded', initChat);
})();
