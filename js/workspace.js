/**
 * PairDocs: Workspace Roles, Collaborator Invitations & Public/Private View Toggle
 */
(function () {
  const FALLBACK_AVATAR =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6"/></svg>'
    );

  let currentDoc = null;
  let currentUser = null;
  let currentRole = 'visitor'; // 'owner' | 'collaborator' | 'visitor'
  let isPublicPreviewMode = false;
  let documentChannel = null;

  function getElements() {
    return {
      ownerControls: document.getElementById('owner-controls'),
      publicToggleInput: document.getElementById('public-toggle-input'),
      publicToggleIcon: document.getElementById('public-toggle-icon'),
      publicToggleLabel: document.getElementById('public-toggle-label'),
      docLockBtn: document.getElementById('doc-lock-btn'),
      docLockIcon: document.getElementById('doc-lock-icon'),
      ownerLockedBadge: document.getElementById('owner-locked-badge'),
      docLockedBanner: document.getElementById('doc-locked-banner'),
      copyShareLinkBtn: document.getElementById('copy-share-link-btn'),
      modalCopyShareLinkBtn: document.getElementById('modal-copy-share-link-btn'),
      openShareModalBtn: document.getElementById('open-share-modal-btn'),
      previewPublicBtn: document.getElementById('preview-public-btn'),
      previewPublicLabel: document.getElementById('preview-public-label'),
      signoutBtn: document.getElementById('signout-btn'),
      moreDropdownDivider: document.getElementById('more-dropdown-divider'),
      exportDropdown: document.getElementById('export-dropdown'),
      exportDropdownBtn: document.getElementById('export-dropdown-btn'),
      moreDropdown: document.getElementById('more-dropdown'),
      moreDropdownBtn: document.getElementById('more-dropdown-btn'),
      shareModalOverlay: document.getElementById('share-modal-overlay'),
      closeShareModalBtn: document.getElementById('close-share-modal-btn'),
      cancelShareModalBtn: document.getElementById('cancel-share-modal-btn'),
      inviteForm: document.getElementById('invite-form'),
      inviteUsernameInput: document.getElementById('invite-username-input'),
      inviteSubmitBtn: document.getElementById('invite-submit-btn'),
      inviteFeedback: document.getElementById('invite-feedback'),
      collaboratorsList: document.getElementById('collaborators-list'),
      collaboratorsCount: document.getElementById('collaborators-count'),
      sidePanel: document.getElementById('side-panel'),
      chatTabBtn: document.getElementById('tab-btn-chat')
    };
  }

  function notify(message, variant) {
    if (typeof window.showToast === 'function') {
      window.showToast(message, variant);
    }
  }

  function setInviteFeedback(message, stateClass) {
    const { inviteFeedback } = getElements();
    if (!inviteFeedback) return;

    if (!message) {
      inviteFeedback.textContent = '';
      inviteFeedback.classList.add('hidden');
      inviteFeedback.classList.remove('is-valid', 'is-invalid');
      return;
    }

    inviteFeedback.textContent = message;
    inviteFeedback.classList.remove('hidden', 'is-valid', 'is-invalid');
    if (stateClass) {
      inviteFeedback.classList.add(stateClass);
    }
  }

  function syncEditorReadOnlyState() {
    const isMember = currentRole === 'owner' || currentRole === 'collaborator';
    const isCollaboratorLocked =
      currentRole === 'collaborator' && Boolean(currentDoc && currentDoc.doc_locked);
    const shouldBeReadOnly = !isMember || isPublicPreviewMode || isCollaboratorLocked;

    if (window.PairDocsEditor && typeof window.PairDocsEditor.setReadOnly === 'function') {
      window.PairDocsEditor.setReadOnly(shouldBeReadOnly);
    }
  }

  function applyDocLockUI() {
    const { docLockBtn, docLockIcon, ownerLockedBadge, docLockedBanner } = getElements();
    const isDocLocked = Boolean(currentDoc && currentDoc.doc_locked);
    const isOwner = currentRole === 'owner';
    const isCollaborator = currentRole === 'collaborator';

    if (docLockBtn) {
      const label = isDocLocked ? 'Unlock Editing' : 'Lock Editing';
      docLockBtn.classList.toggle('hidden', !isOwner);
      docLockBtn.classList.toggle('is-locked', isDocLocked);
      docLockBtn.setAttribute('title', label);
      docLockBtn.setAttribute('aria-label', label);
      docLockBtn.setAttribute('aria-pressed', isDocLocked ? 'true' : 'false');
    }

    if (docLockIcon) {
      docLockIcon.innerHTML = isDocLocked
        ? '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>'
        : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path>';
    }

    if (ownerLockedBadge) {
      ownerLockedBadge.classList.toggle('hidden', !(isOwner && isDocLocked));
    }

    if (docLockedBanner) {
      docLockedBanner.classList.toggle(
        'hidden',
        !(isCollaborator && isDocLocked && !isPublicPreviewMode)
      );
    }

    syncEditorReadOnlyState();
  }

  function applyPublicReadOnlyUI(readOnly) {
    const { previewPublicBtn, previewPublicLabel } = getElements();

    document.body.classList.toggle('is-public-readonly', readOnly);

    if (readOnly && window.PairDocsUI && typeof window.PairDocsUI.closePanel === 'function') {
      window.PairDocsUI.closePanel();
    }

    const label = readOnly ? 'Exit Public Preview' : 'Preview Public';
    if (previewPublicLabel) {
      previewPublicLabel.textContent = label;
    } else if (previewPublicBtn) {
      previewPublicBtn.textContent = label;
    }

    applyDocLockUI();
  }

  function updateVisibilityToggleUI(isPublic) {
    const { publicToggleInput, publicToggleIcon, publicToggleLabel } = getElements();
    if (publicToggleInput) {
      publicToggleInput.checked = Boolean(isPublic);
    }
    if (publicToggleLabel) {
      publicToggleLabel.textContent = isPublic ? 'Public' : 'Private';
    }
    if (publicToggleIcon) {
      publicToggleIcon.innerHTML = isPublic
        ? '<circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>'
        : '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>';
    }
  }

  function renderRoleUI() {
    const {
      ownerControls,
      previewPublicBtn,
      signoutBtn,
      moreDropdownDivider,
      chatTabBtn
    } = getElements();

    const isOwner = currentRole === 'owner';
    const isMember = currentRole === 'owner' || currentRole === 'collaborator';

    if (ownerControls) {
      ownerControls.classList.toggle('hidden', !isOwner);
    }

    if (previewPublicBtn) {
      previewPublicBtn.classList.toggle('hidden', !isMember);
    }

    if (chatTabBtn) {
      chatTabBtn.classList.toggle('hidden', !isMember);
    }

    if (signoutBtn) {
      signoutBtn.classList.toggle('hidden', !currentUser);
    }

    if (moreDropdownDivider) {
      moreDropdownDivider.classList.toggle('hidden', !currentUser);
    }

    updateVisibilityToggleUI(currentDoc && currentDoc.is_public);

    if (!isMember) {
      applyPublicReadOnlyUI(true);
    } else {
      applyPublicReadOnlyUI(isPublicPreviewMode);
    }
  }

  async function resolveDocumentRole(doc) {
    const client = window.supabaseClient;
    if (!client || !doc) return;

    currentDoc = doc;

    const { data: sessionData } = await client.auth.getSession();
    currentUser = sessionData && sessionData.session ? sessionData.session.user : null;

    if (currentUser && doc.owner_id === currentUser.id) {
      currentRole = 'owner';
    } else if (currentUser) {
      const { data: collabRow, error } = await client
        .from('document_collaborators')
        .select('user_id')
        .eq('document_id', doc.id)
        .eq('user_id', currentUser.id)
        .maybeSingle();

      if (!error && collabRow) {
        currentRole = 'collaborator';
      } else {
        currentRole = 'visitor';
      }
    } else {
      currentRole = 'visitor';
    }

    if (currentRole === 'visitor' && !doc.is_public) {
      window.location.replace('index.html');
      return;
    }

    window.pairdocsWorkspaceRole = currentRole;
    window.pairdocsRoleContext = { role: currentRole, user: currentUser, doc: currentDoc };
    window.dispatchEvent(
      new CustomEvent('pairdocs:role-resolved', {
        detail: window.pairdocsRoleContext
      })
    );

    renderRoleUI();
    await subscribeDocumentRealtime();
  }

  async function teardownDocumentRealtime() {
    const client = window.supabaseClient;
    if (!client || !documentChannel) return;
    await client.removeChannel(documentChannel);
    documentChannel = null;
  }

  async function subscribeDocumentRealtime() {
    const client = window.supabaseClient;
    if (!client || !currentDoc) return;

    await teardownDocumentRealtime();

    // Realtime UPDATE events on documents (doc_locked, is_public, content, title)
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

          if (typeof updated.doc_locked === 'boolean') {
            const changed = updated.doc_locked !== Boolean(currentDoc.doc_locked);
            currentDoc.doc_locked = updated.doc_locked;
            applyDocLockUI();

            if (changed && currentRole === 'collaborator') {
              notify(
                updated.doc_locked
                  ? 'Document editing locked by admin'
                  : 'Document editing unlocked by admin',
                updated.doc_locked ? 'warning' : 'success'
              );
            }
          }

          if (typeof updated.is_public === 'boolean') {
            currentDoc.is_public = updated.is_public;
            updateVisibilityToggleUI(updated.is_public);
            if (currentRole === 'visitor' && !updated.is_public) {
              window.location.replace('index.html');
              return;
            }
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

  async function handleToggleDocLock() {
    const client = window.supabaseClient;
    const { docLockBtn } = getElements();
    if (!client || !currentDoc || currentRole !== 'owner' || !docLockBtn) return;

    const nextLocked = !Boolean(currentDoc.doc_locked);
    docLockBtn.disabled = true;

    const { error } = await client
      .from('documents')
      .update({
        doc_locked: nextLocked,
        updated_at: new Date().toISOString()
      })
      .eq('id', currentDoc.id)
      .eq('owner_id', currentUser.id);

    docLockBtn.disabled = false;

    if (error) {
      notify(error.message || 'Failed to update edit lock.', 'error');
      return;
    }

    currentDoc.doc_locked = nextLocked;
    applyDocLockUI();
    notify(
      nextLocked
        ? 'Document editing locked for collaborators'
        : 'Document editing unlocked',
      'info'
    );
  }

  async function handleTogglePublic() {
    const client = window.supabaseClient;
    const { publicToggleInput } = getElements();
    if (!client || !currentDoc || currentRole !== 'owner' || !publicToggleInput) return;

    const nextIsPublic = publicToggleInput.checked;
    publicToggleInput.disabled = true;

    const { error } = await client
      .from('documents')
      .update({
        is_public: nextIsPublic,
        updated_at: new Date().toISOString()
      })
      .eq('id', currentDoc.id)
      .eq('owner_id', currentUser.id);

    publicToggleInput.disabled = false;

    if (error) {
      publicToggleInput.checked = !nextIsPublic;
      updateVisibilityToggleUI(!nextIsPublic);
      notify(error.message || 'Failed to update visibility.', 'error');
      return;
    }

    currentDoc.is_public = nextIsPublic;
    updateVisibilityToggleUI(nextIsPublic);
    notify(nextIsPublic ? 'Document is now Public' : 'Document is now Private', 'success');
  }

  async function handleCopyShareLink() {
    const shareUrl = window.location.href;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = shareUrl;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        tempInput.remove();
      }
      notify('Share link copied to clipboard', 'success');
    } catch (_err) {
      notify('Unable to copy link. Copy the URL from your address bar.', 'error');
    }
  }

  function createCollaboratorRow(collab) {
    const profile = collab.profiles || {};
    const li = document.createElement('li');
    li.className = 'collaborator-item';

    const info = document.createElement('div');
    info.className = 'collaborator-info';

    const avatar = document.createElement('img');
    avatar.className = 'user-avatar';
    avatar.referrerPolicy = 'no-referrer';
    avatar.onerror = function () {
      avatar.onerror = null;
      avatar.src = FALLBACK_AVATAR;
    };
    avatar.src = profile.avatar_url || FALLBACK_AVATAR;
    avatar.alt = profile.username ? `@${profile.username}` : 'Collaborator avatar';

    const meta = document.createElement('div');
    meta.className = 'collaborator-meta';

    const nameEl = document.createElement('span');
    nameEl.className = 'collaborator-name';
    nameEl.textContent = profile.full_name || `@${profile.username || 'user'}`;

    const handleEl = document.createElement('span');
    handleEl.className = 'collaborator-handle font-mono';
    handleEl.textContent = profile.username ? `@${profile.username}` : collab.user_id;

    meta.appendChild(nameEl);
    meta.appendChild(handleEl);
    info.appendChild(avatar);
    info.appendChild(meta);
    li.appendChild(info);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-danger btn-sm';
    removeBtn.textContent = 'Remove';
    removeBtn.setAttribute(
      'aria-label',
      `Remove ${profile.username ? `@${profile.username}` : 'collaborator'}`
    );
    removeBtn.addEventListener('click', function () {
      removeCollaborator(collab.user_id, profile.username, removeBtn);
    });

    li.appendChild(removeBtn);
    return li;
  }

  async function loadCollaborators() {
    const client = window.supabaseClient;
    const { collaboratorsList, collaboratorsCount } = getElements();
    if (!client || !currentDoc || !collaboratorsList) return;

    collaboratorsList.innerHTML = '<li class="text-xs text-muted">Loading collaborators...</li>';

    const { data, error } = await client
      .from('document_collaborators')
      .select('user_id, profiles (id, username, full_name, avatar_url)')
      .eq('document_id', currentDoc.id);

    if (error) {
      collaboratorsList.innerHTML = '';
      const errLi = document.createElement('li');
      errLi.className = 'text-xs text-muted';
      errLi.textContent = error.message || 'Unable to load collaborators.';
      collaboratorsList.appendChild(errLi);
      return;
    }

    const rows = data || [];
    if (collaboratorsCount) {
      collaboratorsCount.textContent = String(rows.length);
    }

    collaboratorsList.innerHTML = '';
    if (rows.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'text-xs text-muted';
      emptyLi.textContent = 'No collaborators invited yet.';
      collaboratorsList.appendChild(emptyLi);
      return;
    }

    rows.forEach(function (row) {
      collaboratorsList.appendChild(createCollaboratorRow(row));
    });
  }

  async function removeCollaborator(userId, username, buttonEl) {
    const client = window.supabaseClient;
    if (!client || !currentDoc || currentRole !== 'owner') return;

    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Removing...';
    }

    const { error } = await client
      .from('document_collaborators')
      .delete()
      .eq('document_id', currentDoc.id)
      .eq('user_id', userId);

    if (error) {
      if (buttonEl) {
        buttonEl.disabled = false;
        buttonEl.textContent = 'Remove';
      }
      setInviteFeedback(error.message || 'Could not remove collaborator.', 'is-invalid');
      notify(error.message || 'Could not remove collaborator.', 'error');
      return;
    }

    notify(username ? `Removed @${username}` : 'Collaborator removed', 'info');
    await loadCollaborators();
  }

  async function handleInviteSubmit(event) {
    event.preventDefault();

    const client = window.supabaseClient;
    const { inviteUsernameInput, inviteSubmitBtn } = getElements();
    if (!client || !currentDoc || currentRole !== 'owner' || !inviteUsernameInput) return;

    const cleaned = inviteUsernameInput.value.trim().replace(/^@+/, '').toLowerCase();
    if (!cleaned) {
      setInviteFeedback('Enter a @username to invite.', 'is-invalid');
      return;
    }

    setInviteFeedback('');
    if (inviteSubmitBtn) {
      inviteSubmitBtn.disabled = true;
      inviteSubmitBtn.textContent = 'Inviting...';
    }

    const { data: targetProfile, error: lookupError } = await client
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .eq('username', cleaned)
      .maybeSingle();

    if (lookupError) {
      if (inviteSubmitBtn) {
        inviteSubmitBtn.disabled = false;
        inviteSubmitBtn.textContent = 'Invite';
      }
      const msg = lookupError.message || 'Failed to look up user.';
      setInviteFeedback(msg, 'is-invalid');
      notify(msg, 'error');
      return;
    }

    if (!targetProfile) {
      if (inviteSubmitBtn) {
        inviteSubmitBtn.disabled = false;
        inviteSubmitBtn.textContent = 'Invite';
      }
      const msg = `No PairDocs user found with @${cleaned}.`;
      setInviteFeedback(msg, 'is-invalid');
      notify(msg, 'error');
      return;
    }

    if (targetProfile.id === currentDoc.owner_id) {
      if (inviteSubmitBtn) {
        inviteSubmitBtn.disabled = false;
        inviteSubmitBtn.textContent = 'Invite';
      }
      setInviteFeedback('You are already the owner of this document.', 'is-invalid');
      return;
    }

    const { error: insertError } = await client
      .from('document_collaborators')
      .insert({
        document_id: currentDoc.id,
        user_id: targetProfile.id
      });

    if (inviteSubmitBtn) {
      inviteSubmitBtn.disabled = false;
      inviteSubmitBtn.textContent = 'Invite';
    }

    if (insertError) {
      if (insertError.code === '23505') {
        const msg = `@${targetProfile.username} is already a collaborator.`;
        setInviteFeedback(msg, 'is-invalid');
        notify(msg, 'warning');
      } else {
        const msg = insertError.message || 'Could not add collaborator.';
        setInviteFeedback(msg, 'is-invalid');
        notify(msg, 'error');
      }
      return;
    }

    inviteUsernameInput.value = '';
    setInviteFeedback(`Invited @${targetProfile.username}.`, 'is-valid');
    notify(`Invited @${targetProfile.username}`, 'success');
    await loadCollaborators();
  }

  function openShareModal() {
    const { shareModalOverlay, inviteUsernameInput } = getElements();
    if (!shareModalOverlay || currentRole !== 'owner') return;

    setInviteFeedback('');
    if (inviteUsernameInput) inviteUsernameInput.value = '';
    shareModalOverlay.classList.add('is-open');
    loadCollaborators();

    if (inviteUsernameInput) {
      setTimeout(function () {
        inviteUsernameInput.focus();
      }, 50);
    }
  }

  function closeShareModal() {
    const { shareModalOverlay } = getElements();
    if (shareModalOverlay) {
      shareModalOverlay.classList.remove('is-open');
    }
    setInviteFeedback('');
  }

  function closeAllHeaderDropdowns(exceptEl) {
    const { exportDropdown, exportDropdownBtn, moreDropdown, moreDropdownBtn } = getElements();
    [
      { wrap: exportDropdown, btn: exportDropdownBtn },
      { wrap: moreDropdown, btn: moreDropdownBtn }
    ].forEach(function (pair) {
      if (!pair.wrap || pair.wrap === exceptEl) return;
      pair.wrap.classList.remove('is-open');
      if (pair.btn) pair.btn.setAttribute('aria-expanded', 'false');
    });
  }

  function setupHeaderDropdown(wrapEl, btnEl) {
    if (!wrapEl || !btnEl) return;

    btnEl.addEventListener('click', function (event) {
      event.stopPropagation();
      const willOpen = !wrapEl.classList.contains('is-open');
      closeAllHeaderDropdowns(wrapEl);
      wrapEl.classList.toggle('is-open', willOpen);
      btnEl.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    const menu = wrapEl.querySelector('.dropdown-menu');
    if (menu) {
      menu.addEventListener('click', function (event) {
        if (event.target.closest('.dropdown-item')) {
          closeAllHeaderDropdowns(null);
        }
      });
    }
  }

  function initWorkspace() {
    const {
      publicToggleInput,
      docLockBtn,
      copyShareLinkBtn,
      modalCopyShareLinkBtn,
      openShareModalBtn,
      previewPublicBtn,
      exportDropdown,
      exportDropdownBtn,
      moreDropdown,
      moreDropdownBtn,
      shareModalOverlay,
      closeShareModalBtn,
      cancelShareModalBtn,
      inviteForm
    } = getElements();

    setupHeaderDropdown(exportDropdown, exportDropdownBtn);
    setupHeaderDropdown(moreDropdown, moreDropdownBtn);

    document.addEventListener('click', function (event) {
      if (!event.target.closest('.header-dropdown')) {
        closeAllHeaderDropdowns(null);
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        closeAllHeaderDropdowns(null);
      }
    });

    if (publicToggleInput) {
      publicToggleInput.addEventListener('change', handleTogglePublic);
    }

    if (docLockBtn) {
      docLockBtn.addEventListener('click', handleToggleDocLock);
    }

    if (copyShareLinkBtn) {
      copyShareLinkBtn.addEventListener('click', handleCopyShareLink);
    }

    if (modalCopyShareLinkBtn) {
      modalCopyShareLinkBtn.addEventListener('click', handleCopyShareLink);
    }

    if (openShareModalBtn) {
      openShareModalBtn.addEventListener('click', openShareModal);
    }

    if (previewPublicBtn) {
      previewPublicBtn.addEventListener('click', function () {
        isPublicPreviewMode = !isPublicPreviewMode;
        applyPublicReadOnlyUI(isPublicPreviewMode);
      });
    }

    if (closeShareModalBtn) {
      closeShareModalBtn.addEventListener('click', closeShareModal);
    }

    if (cancelShareModalBtn) {
      cancelShareModalBtn.addEventListener('click', closeShareModal);
    }

    if (inviteForm) {
      inviteForm.addEventListener('submit', handleInviteSubmit);
    }

    if (shareModalOverlay) {
      shareModalOverlay.addEventListener('click', function (event) {
        if (event.target === shareModalOverlay) {
          closeShareModal();
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && shareModalOverlay.classList.contains('is-open')) {
          closeShareModal();
        }
      });
    }

    if (window.pairdocsDocumentUnavailable) {
      window.location.replace('index.html');
      return;
    }

    if (window.pairdocsCurrentDoc) {
      resolveDocumentRole(window.pairdocsCurrentDoc);
    }
  }

  window.addEventListener('pairdocs:document-loaded', function (event) {
    if (event.detail && event.detail.doc) {
      resolveDocumentRole(event.detail.doc);
    }
  });

  window.addEventListener('pairdocs:document-unavailable', function () {
    window.location.replace('index.html');
  });

  window.addEventListener('pairdocs:signed-out', function () {
    teardownDocumentRealtime();
    if (currentDoc) {
      isPublicPreviewMode = false;
      resolveDocumentRole(currentDoc);
    }
  });

  window.addEventListener('beforeunload', function () {
    teardownDocumentRealtime();
  });

  document.addEventListener('DOMContentLoaded', initWorkspace);
})();
