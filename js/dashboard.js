/**
 * PairDocs: Authenticated User Dashboard
 */
(function () {
  let currentUser = null;
  let loadSeq = 0;
  let pendingDeleteDoc = null;
  let isCreatingDoc = false;

  function getElements() {
    return {
      newDocBtn: document.getElementById('new-doc-btn'),
      starterNewDocBtn: document.getElementById('starter-new-doc-card'),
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

  function createSvgIcon(width, height, strokeWidth, shapes) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', String(strokeWidth));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    shapes.forEach(function (spec) {
      const el = document.createElementNS('http://www.w3.org/2000/svg', spec.tag);
      Object.keys(spec.attrs).forEach(function (key) {
        el.setAttribute(key, spec.attrs[key]);
      });
      svg.appendChild(el);
    });

    return svg;
  }

  function createTrashIcon() {
    return createSvgIcon(15, 15, 2, [
      { tag: 'path', attrs: { d: 'M3 6h18' } },
      { tag: 'path', attrs: { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' } },
      { tag: 'path', attrs: { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' } }
    ]);
  }

  function createLockIcon() {
    return createSvgIcon(11, 11, 2.2, [
      { tag: 'rect', attrs: { x: '3', y: '11', width: '18', height: '11', rx: '2', ry: '2' } },
      { tag: 'path', attrs: { d: 'M7 11V7a5 5 0 0 1 10 0v4' } }
    ]);
  }

  function createStarterPageIcon() {
    return createSvgIcon(24, 24, 1.8, [
      { tag: 'path', attrs: { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' } },
      { tag: 'polyline', attrs: { points: '14 2 14 8 20 8' } },
      { tag: 'line', attrs: { x1: '12', y1: '12', x2: '12', y2: '18' } },
      { tag: 'line', attrs: { x1: '9', y1: '15', x2: '15', y2: '15' } }
    ]);
  }

  function toMarkdownFilename(rawTitle) {
    const cleaned = (rawTitle || 'Untitled Document')
      .trim()
      .replace(/\.(md|docx)$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return `${cleaned || 'untitled-document'}.md`;
  }

  function extractDocumentExcerpt(rawContent) {
    if (!rawContent || typeof rawContent !== 'string') return '';

    const normalized = rawContent
      .replace(/\r\n?/g, '\n')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/^```[^\n]*$/gm, '')
      .replace(/^~~~[^\n]*$/gm, '')
      .replace(/^\s*([-*_])\s*(\1\s*){2,}$/gm, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '');

    const lines = normalized
      .split('\n')
      .map(function (line) {
        return line
          .replace(/^\s{0,3}#{1,6}\s+/, '')
          .replace(/^\s{0,3}(?:>\s?)+/, '')
          .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s*)?/, '')
          .replace(/(\*\*|__|~~|`)/g, '')
          .replace(/(^|\s)[*_](?=\S)/g, '$1')
          .replace(/(\S)[*_](?=[\s.,;:!?)]|$)/g, '$1')
          .trim();
      })
      .filter(Boolean)
      .slice(0, 8);

    return lines.join('\n').trim();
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

  function buildStarterCard() {
    const starter = document.createElement('button');
    starter.type = 'button';
    starter.id = 'starter-new-doc-card';
    starter.className = 'doc-card doc-card-starter';
    starter.setAttribute('aria-label', 'Create a new blank Markdown document');

    const iconWrap = document.createElement('span');
    iconWrap.className = 'doc-starter-page-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.appendChild(createStarterPageIcon());

    const label = document.createElement('span');
    label.className = 'doc-starter-title';
    label.textContent = 'New Document';

    const sub = document.createElement('span');
    sub.className = 'doc-starter-sub';
    sub.textContent = 'Start a blank Markdown page';

    starter.appendChild(iconWrap);
    starter.appendChild(label);
    starter.appendChild(sub);
    starter.addEventListener('click', handleCreateNewDoc);
    return starter;
  }

  function buildDocumentCard(doc, isOwned) {
    const docUrl = `workspace.html?id=${encodeURIComponent(doc.id)}`;
    const titleText = doc.title || 'Untitled Document';
    const card = document.createElement('article');
    card.className = 'doc-card';

    const previewZone = document.createElement('div');
    previewZone.className = 'doc-card-preview';

    const excerptEl = document.createElement('p');
    const excerptText = extractDocumentExcerpt(doc.content);
    excerptEl.className = excerptText ? 'doc-card-excerpt' : 'doc-card-excerpt is-empty';
    excerptEl.textContent = excerptText || 'Empty document...';
    previewZone.appendChild(excerptEl);

    const footer = document.createElement('div');
    footer.className = 'doc-card-footer';

    const titleRow = document.createElement('div');
    titleRow.className = 'doc-card-title-row';

    const titleLink = document.createElement('a');
    titleLink.href = docUrl;
    titleLink.className = 'doc-card-title';
    titleLink.textContent = titleText;
    titleLink.title = titleText;
    titleRow.appendChild(titleLink);

    if (isOwned) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-ghost btn-icon doc-delete-btn';
      deleteBtn.setAttribute('aria-label', `Delete ${titleText}`);
      deleteBtn.title = 'Delete document';
      deleteBtn.appendChild(createTrashIcon());
      deleteBtn.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        openDeleteModal(doc);
      });
      titleRow.appendChild(deleteBtn);
    }

    const fileTag = document.createElement('div');
    fileTag.className = 'doc-card-filename';
    fileTag.textContent = toMarkdownFilename(titleText);

    const bottomRow = document.createElement('div');
    bottomRow.className = 'doc-card-bottom';

    const meta = document.createElement('div');
    meta.className = 'doc-card-meta';

    const visibilityBadge = document.createElement('span');
    visibilityBadge.className = doc.is_public ? 'badge badge-accent' : 'badge badge-neutral';
    visibilityBadge.textContent = doc.is_public ? 'Public' : 'Private';
    meta.appendChild(visibilityBadge);

    if (doc.doc_locked) {
      const lockBadge = document.createElement('span');
      lockBadge.className = 'badge badge-warning';
      lockBadge.title = 'Editing locked by owner';
      lockBadge.appendChild(createLockIcon());
      const lockText = document.createElement('span');
      lockText.textContent = 'Locked';
      lockBadge.appendChild(lockText);
      meta.appendChild(lockBadge);
    }

    const timestamp = document.createElement('time');
    const rawDate = doc.updated_at || doc.created_at;
    timestamp.className = 'doc-card-time';
    if (rawDate) {
      timestamp.dateTime = rawDate;
      timestamp.title = new Date(rawDate).toLocaleString();
    }
    timestamp.textContent = `Updated ${formatTimestamp(rawDate)}`;

    bottomRow.appendChild(meta);
    bottomRow.appendChild(timestamp);

    footer.appendChild(titleRow);
    footer.appendChild(fileTag);
    footer.appendChild(bottomRow);

    card.appendChild(previewZone);
    card.appendChild(footer);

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

    if (options.showStarterCard) {
      gridEl.appendChild(buildStarterCard());
    }

    if (docs.length === 0 && !options.showStarterCard) {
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
        .select('id, owner_id, title, content, is_public, doc_locked, updated_at, created_at')
        .eq('owner_id', user.id)
        .order('updated_at', { ascending: false }),
      client
        .from('document_collaborators')
        .select(
          'document_id, documents (id, owner_id, title, content, is_public, doc_locked, updated_at, created_at)'
        )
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
      showStarterCard: true,
      emptyMessage: 'No Markdown documents yet. Click "+ New Markdown Doc" to create your first.'
    });

    renderDocumentSection(sharedDocsGrid, sharedDocsCount, sharedDocs, {
      isOwned: false,
      showStarterCard: false,
      emptyMessage: 'No documents have been shared with you yet.'
    });
  }

  async function handleCreateNewDoc() {
    const client = window.supabaseClient;
    if (!client || !currentUser || isCreatingDoc) return;

    const { newDocBtn, starterNewDocBtn } = getElements();
    isCreatingDoc = true;
    showDashboardError('');

    if (newDocBtn) {
      newDocBtn.disabled = true;
      newDocBtn.textContent = 'Creating...';
    }
    if (starterNewDocBtn) {
      starterNewDocBtn.disabled = true;
    }

    const { data, error } = await client
      .from('documents')
      .insert({
        owner_id: currentUser.id,
        title: 'Untitled Document',
        content: '# Untitled Document\n\nStart writing...',
        is_public: false,
        doc_locked: false
      })
      .select('id')
      .single();

    if (error || !data) {
      isCreatingDoc = false;
      if (newDocBtn) {
        newDocBtn.disabled = false;
        newDocBtn.textContent = '+ New Markdown Doc';
      }
      if (starterNewDocBtn) {
        starterNewDocBtn.disabled = false;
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
