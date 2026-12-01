/**
 * PairDocs — Authenticated User Dashboard
 */
(function () {
  let currentUser = null;
  let loadSeq = 0;
  let pendingDeleteDoc = null;

  function getElements() {
    return {
      newDocBtn: document.getElementById('new-doc-btn'),
      dashboardError: document.getElementById('dashboard-error'),
      myDocsGrid: document.getElementById('my-docs-grid'),
      myDocsCount: document.getElementById('my-docs-count'),
      sharedDocsGrid: document.getElementById('shared-docs-grid'),
      sharedDocsCount: document.getElementById('shared-docs-count'),
      deleteModal: document.getElementById('delete-doc-modal'),
      deleteDocName: document.getElementById('delete-doc-name'),
      deleteDocError: document.getElementById('delete-doc-error'),
      closeDeleteModalBtn: document.getElementById('close-delete-modal-btn'),
      cancelDeleteBtn: document.getElementById('cancel-delete-btn'),
      confirmDeleteBtn: document.getElementById('confirm-delete-btn')
    };
  }

  function showDashboardError(message) {
    const { dashboardError } = getElements();
    if (!dashboardError) return;
    if (message) {
      dashboardError.textContent = message;
      dashboardError.classList.remove('hidden');
    } else {
      dashboardError.textContent = '';
      dashboardError.classList.add('hidden');
    }
  }

  function formatTimestamp(isoString) {
    if (!isoString) return 'Just now';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return 'Unknown';

    const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSeconds < 60) return 'Just now';
    if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`;
    if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`;
    if (diffSeconds < 604800) return `${Math.floor(diffSeconds / 86400)}d ago`;

    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  function createTrashIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const paths = [
      'M3 6h18',
      'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
      'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'
    ];
    paths.forEach(function (d) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });

    return svg;
  }

  function openDeleteModal(doc) {
    const { deleteModal, deleteDocName, deleteDocError, confirmDeleteBtn } = getElements();
    if (!deleteModal) return;

    pendingDeleteDoc = doc;
    if (deleteDocName) {
      deleteDocName.textContent = doc.title || 'Untitled Document';
    }
    if (deleteDocError) {
      deleteDocError.textContent = '';
      deleteDocError.classList.add('hidden');
    }
    if (confirmDeleteBtn) {
      confirmDeleteBtn.disabled = false;
      confirmDeleteBtn.textContent = 'Delete';
    }

    deleteModal.classList.add('is-open');
  }

  function closeDeleteModal() {
    const { deleteModal } = getElements();
    pendingDeleteDoc = null;
    if (deleteModal) {
      deleteModal.classList.remove('is-open');
    }
  }

  function buildDocumentCard(doc, isOwned) {
    const docUrl = `workspace.html?id=${encodeURIComponent(doc.id)}`;
    const card = document.createElement('article');
    card.className = 'doc-card';
    card.style.cursor = 'pointer';

    const inner = document.createElement('div');
    inner.className = 'doc-card-link';

    const top = document.createElement('div');
    top.className = 'doc-card-top';

    const titleLink = document.createElement('a');
    titleLink.href = docUrl;
    titleLink.className = 'doc-card-title';
    titleLink.textContent = doc.title || 'Untitled Document';
    top.appendChild(titleLink);

    if (isOwned) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-ghost btn-icon doc-delete-btn';
      deleteBtn.setAttribute('aria-label', `Delete ${doc.title || 'Untitled Document'}`);
      deleteBtn.title = 'Delete document';
      deleteBtn.appendChild(createTrashIcon());
      deleteBtn.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openDeleteModal(doc);
      });
      top.appendChild(deleteBtn);
    }

    const footer = document.createElement('div');
    footer.className = 'doc-card-footer';

    const meta = document.createElement('div');
    meta.className = 'doc-card-meta';

    const visibilityBadge = document.createElement('span');
    visibilityBadge.className = doc.is_public ? 'badge badge-accent' : 'badge badge-neutral';
    visibilityBadge.textContent = doc.is_public ? 'Public' : 'Private';
    meta.appendChild(visibilityBadge);

    const timestamp = document.createElement('time');
    const rawDate = doc.updated_at || doc.created_at;
    timestamp.className = 'text-xs text-muted';
    if (rawDate) {
      timestamp.dateTime = rawDate;
      timestamp.title = new Date(rawDate).toLocaleString();
    }
    timestamp.textContent = `Updated ${formatTimestamp(rawDate)}`;

    footer.appendChild(meta);
    footer.appendChild(timestamp);

    inner.appendChild(top);
    inner.appendChild(footer);
    card.appendChild(inner);

    card.addEventListener('click', function (event) {
      if (event.target.closest('button')) return;
      if (event.target.closest('a')) return;
      if (event.metaKey || event.ctrlKey) {
        window.open(docUrl, '_blank', 'noopener');
      } else {
        window.location.href = docUrl;
      }
    });

    return card;
  }

  function renderDocumentSection(gridEl, countEl, docs, options) {
    if (!gridEl) return;
    gridEl.innerHTML = '';

    if (countEl) {
      countEl.textContent = String(docs.length);
    }

    if (docs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'doc-empty-state';
      empty.textContent = options.emptyMessage;
      gridEl.appendChild(empty);
      return;
    }

    docs.forEach(function (doc) {
      gridEl.appendChild(buildDocumentCard(doc, options.isOwned));
    });
  }

  async function loadDashboardDocuments(user) {
    const client = window.supabaseClient;
    if (!client || !user) return;

    const seq = ++loadSeq;
    const { myDocsGrid, myDocsCount, sharedDocsGrid, sharedDocsCount } = getElements();

    showDashboardError('');

    const [ownedResult, sharedResult] = await Promise.all([
      client
        .from('documents')
        .select('id, owner_id, title, is_public, updated_at, created_at')
        .eq('owner_id', user.id)
        .order('updated_at', { ascending: false }),
      client
        .from('document_collaborators')
        .select('document_id, documents (id, owner_id, title, is_public, updated_at, created_at)')
        .eq('user_id', user.id)
    ]);

    if (seq !== loadSeq) return;

    if (ownedResult.error || sharedResult.error) {
      const errMsg =
        (ownedResult.error && ownedResult.error.message) ||
        (sharedResult.error && sharedResult.error.message) ||
        'Failed to load documents.';
      showDashboardError(errMsg);
      if (typeof window.showToast === 'function') window.showToast(errMsg, 'error');
    }

    const ownedDocs = ownedResult.data || [];
    const sharedDocs = (sharedResult.data || [])
      .map(function (row) {
        return row.documents;
      })
      .filter(function (doc) {
        return doc && doc.owner_id !== user.id;
      })
      .sort(function (a, b) {
        return new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at);
      });

    renderDocumentSection(myDocsGrid, myDocsCount, ownedDocs, {
      isOwned: true,
      emptyMessage: 'No Markdown documents yet. Click "+ New Markdown Doc" to create your first.'
    });

    renderDocumentSection(sharedDocsGrid, sharedDocsCount, sharedDocs, {
      isOwned: false,
      emptyMessage: 'No documents have been shared with you yet.'
    });
  }

  async function handleCreateNewDoc() {
    const client = window.supabaseClient;
    if (!client || !currentUser) return;

    const { newDocBtn } = getElements();
    showDashboardError('');

    if (newDocBtn) {
      newDocBtn.disabled = true;
      newDocBtn.textContent = 'Creating...';
    }

    const { data, error } = await client
      .from('documents')
      .insert({
        owner_id: currentUser.id,
        title: 'Untitled Document',
        content: '# Untitled Document\n\nStart writing...',
        is_public: false,
        chat_locked: false
      })
      .select('id')
      .single();

    if (error || !data) {
      if (newDocBtn) {
        newDocBtn.disabled = false;
        newDocBtn.textContent = '+ New Markdown Doc';
      }
      const msg = (error && error.message) || 'Could not create a new document.';
      showDashboardError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      return;
    }

    window.location.href = `workspace.html?id=${encodeURIComponent(data.id)}`;
  }

  async function handleConfirmDelete() {
    const client = window.supabaseClient;
    if (!client || !currentUser || !pendingDeleteDoc) return;

    const { confirmDeleteBtn, deleteDocError } = getElements();
    if (confirmDeleteBtn) {
      confirmDeleteBtn.disabled = true;
      confirmDeleteBtn.textContent = 'Deleting...';
    }
    if (deleteDocError) {
      deleteDocError.textContent = '';
      deleteDocError.classList.add('hidden');
    }

    const { error } = await client
      .from('documents')
      .delete()
      .eq('id', pendingDeleteDoc.id)
      .eq('owner_id', currentUser.id);

    if (error) {
      if (confirmDeleteBtn) {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = 'Delete';
      }
      const msg = error.message || 'Could not delete document.';
      if (deleteDocError) {
        deleteDocError.textContent = msg;
        deleteDocError.classList.remove('hidden');
      }
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      return;
    }

    closeDeleteModal();
    if (typeof window.showToast === 'function') {
      window.showToast('Document deleted', 'info');
    }
    await loadDashboardDocuments(currentUser);
  }

  function resetDashboard() {
    currentUser = null;
    loadSeq++;
    closeDeleteModal();
    showDashboardError('');

    const { myDocsGrid, myDocsCount, sharedDocsGrid, sharedDocsCount } = getElements();
    if (myDocsGrid) myDocsGrid.innerHTML = '';
    if (sharedDocsGrid) sharedDocsGrid.innerHTML = '';
    if (myDocsCount) myDocsCount.textContent = '0';
    if (sharedDocsCount) sharedDocsCount.textContent = '0';
  }

  function initDashboard() {
    const {
      newDocBtn,
      deleteModal,
      closeDeleteModalBtn,
      cancelDeleteBtn,
      confirmDeleteBtn
    } = getElements();

    if (newDocBtn) {
      newDocBtn.addEventListener('click', handleCreateNewDoc);
    }

    if (closeDeleteModalBtn) {
      closeDeleteModalBtn.addEventListener('click', closeDeleteModal);
    }

    if (cancelDeleteBtn) {
      cancelDeleteBtn.addEventListener('click', closeDeleteModal);
    }

    if (confirmDeleteBtn) {
      confirmDeleteBtn.addEventListener('click', handleConfirmDelete);
    }

    if (deleteModal) {
      deleteModal.addEventListener('click', function (event) {
        if (event.target === deleteModal) {
          closeDeleteModal();
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && deleteModal.classList.contains('is-open')) {
          closeDeleteModal();
        }
      });
    }

    if (window.pairdocsAuthState && window.pairdocsAuthState.session && window.pairdocsAuthState.profile) {
      currentUser = window.pairdocsAuthState.session.user;
      loadDashboardDocuments(currentUser);
    }
  }

  window.addEventListener('pairdocs:authenticated', function (event) {
    const session = event.detail && event.detail.session;
    if (!session || !session.user) return;
    currentUser = session.user;
    loadDashboardDocuments(currentUser);
  });

  window.addEventListener('pairdocs:signed-out', resetDashboard);

  document.addEventListener('DOMContentLoaded', initDashboard);
})();
