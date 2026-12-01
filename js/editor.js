/**
 * PairDocs — Core Markdown Editor, Live Preview, Formatting Toolbar & Auto-Save
 */
(function () {
  const AUTOSAVE_DELAY_MS = 800;

  let docId = null;
  let autoSaveTimer = null;
  let saveSeq = 0;
  let isDocumentLoaded = false;
  let isReadOnlyMode = false;
  let hasPendingLocalChanges = false;
  let savedSelection = { start: 0, end: 0 };

  function getElements() {
    return {
      titleInput: document.getElementById('doc-title-input'),
      titleReadonly: document.getElementById('doc-title-readonly'),
      editorTextarea: document.getElementById('markdown-editor'),
      previewEl: document.getElementById('markdown-preview'),
      saveStatusBadge: document.getElementById('save-status-badge'),
      exportBtn: document.getElementById('export-md-btn'),
      errorBar: document.getElementById('workspace-error-bar'),
      errorText: document.getElementById('workspace-error-text'),
      toolbarBtns: document.querySelectorAll('.formatting-toolbar [data-md-action]'),
      toggleChatBtn: document.getElementById('toggle-chat-btn'),
      chatPane: document.getElementById('workspace-chat-pane'),
      postimagesModal: document.getElementById('postimages-modal'),
      postimagesForm: document.getElementById('postimages-form'),
      postimagesAltInput: document.getElementById('postimages-alt-input'),
      postimagesUrlInput: document.getElementById('postimages-url-input'),
      postimagesError: document.getElementById('postimages-error'),
      closePostimagesBtn: document.getElementById('close-postimages-modal-btn'),
      cancelPostimagesBtn: document.getElementById('cancel-postimages-modal-btn')
    };
  }

  function setSaveStatus(label, variantClass) {
    const { saveStatusBadge } = getElements();
    if (!saveStatusBadge) return;
    saveStatusBadge.textContent = label;
    saveStatusBadge.classList.remove(
      'badge-neutral',
      'badge-success',
      'badge-warning',
      'badge-danger',
      'badge-accent'
    );
    saveStatusBadge.classList.add(variantClass || 'badge-neutral');
  }

  function showWorkspaceError(message) {
    const { errorBar, errorText } = getElements();
    if (!errorBar || !errorText) return;
    errorText.textContent = message;
    errorBar.classList.remove('hidden');
  }

  function setEditorEnabled(enabled) {
    const { titleInput, editorTextarea, exportBtn, toolbarBtns } = getElements();
    if (titleInput) titleInput.disabled = !enabled;
    if (editorTextarea) editorTextarea.disabled = !enabled;
    if (exportBtn) exportBtn.disabled = !enabled;
    toolbarBtns.forEach(function (btn) {
      btn.disabled = !enabled;
    });
  }

  function renderPreview(rawText) {
    const { previewEl } = getElements();
    if (!previewEl) return;

    const markdownText = rawText || '';
    if (window.marked && typeof window.marked.parse === 'function') {
      const parsedHtml = window.marked.parse(markdownText);
      previewEl.innerHTML =
        window.DOMPurify && typeof window.DOMPurify.sanitize === 'function'
          ? window.DOMPurify.sanitize(parsedHtml)
          : parsedHtml;
    } else {
      previewEl.textContent = markdownText;
    }
  }

  async function saveDocument(seq) {
    const client = window.supabaseClient;
    const { titleInput, titleReadonly, editorTextarea } = getElements();
    if (
      !client ||
      !docId ||
      !isDocumentLoaded ||
      isReadOnlyMode ||
      !titleInput ||
      !editorTextarea
    ) {
      return;
    }

    const title = titleInput.value.trim() || 'Untitled Document';
    const content = editorTextarea.value;
    const updatedAt = new Date().toISOString();

    setSaveStatus('Saving...', 'badge-warning');

    const { error } = await client
      .from('documents')
      .update({
        title: title,
        content: content,
        updated_at: updatedAt
      })
      .eq('id', docId);

    if (seq !== saveSeq) return;

    if (error) {
      setSaveStatus('Save failed', 'badge-danger');
      showWorkspaceError(error.message || 'Unable to save changes to Supabase.');
      return;
    }

    if (titleReadonly) titleReadonly.textContent = title;
    document.title = `${title} — PairDocs`;
    hasPendingLocalChanges = false;
    setSaveStatus('All changes saved', 'badge-success');
  }

  function scheduleAutoSave() {
    if (!isDocumentLoaded || isReadOnlyMode || !docId) return;

    const seq = ++saveSeq;
    hasPendingLocalChanges = true;
    clearTimeout(autoSaveTimer);
    setSaveStatus('Saving...', 'badge-warning');

    autoSaveTimer = setTimeout(function () {
      saveDocument(seq);
    }, AUTOSAVE_DELAY_MS);
  }

  function applyMarkdownFormat(action) {
    const { editorTextarea } = getElements();
    if (!editorTextarea || editorTextarea.disabled) return;

    const start = editorTextarea.selectionStart;
    const end = editorTextarea.selectionEnd;
    const value = editorTextarea.value;
    const selected = value.slice(start, end);

    let replacement = '';
    let selectStartOffset = 0;
    let selectEndOffset = 0;
    let replaceFrom = start;
    let replaceTo = end;

    switch (action) {
      case 'bold': {
        const inner = selected || 'bold text';
        replacement = `**${inner}**`;
        selectStartOffset = 2;
        selectEndOffset = 2 + inner.length;
        break;
      }
      case 'italic': {
        const inner = selected || 'italic text';
        replacement = `*${inner}*`;
        selectStartOffset = 1;
        selectEndOffset = 1 + inner.length;
        break;
      }
      case 'heading': {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        if (selected) {
          replacement = `## ${selected}`;
          selectStartOffset = 3;
          selectEndOffset = replacement.length;
        } else {
          const lineEndIdx = value.indexOf('\n', start);
          const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
          const currentLine = value.slice(lineStart, lineEnd);

          if (currentLine.startsWith('## ')) {
            editorTextarea.focus();
            return;
          }

          if (currentLine.length === 0) {
            replaceFrom = lineStart;
            replaceTo = lineStart;
            replacement = '## Heading';
            selectStartOffset = 3;
            selectEndOffset = replacement.length;
          } else {
            replaceFrom = lineStart;
            replaceTo = lineStart;
            replacement = '## ';
            selectStartOffset = 3;
            selectEndOffset = 3;
          }
        }
        break;
      }
      case 'code': {
        const inner = selected || 'code';
        const needsLeadingNewline = start > 0 && value[start - 1] !== '\n';
        const prefix = needsLeadingNewline ? '\n```\n' : '```\n';
        const suffix = '\n```';
        replacement = `${prefix}${inner}${suffix}`;
        selectStartOffset = prefix.length;
        selectEndOffset = prefix.length + inner.length;
        break;
      }
      case 'link': {
        if (selected) {
          const placeholderUrl = 'https://example.com';
          replacement = `[${selected}](${placeholderUrl})`;
          selectStartOffset = selected.length + 3;
          selectEndOffset = selectStartOffset + placeholderUrl.length;
        } else {
          const linkText = 'link text';
          replacement = `[${linkText}](https://example.com)`;
          selectStartOffset = 1;
          selectEndOffset = 1 + linkText.length;
        }
        break;
      }
      case 'image': {
        openPostimagesModal(selected);
        return;
      }
      default:
        return;
    }

    editorTextarea.setRangeText(replacement, replaceFrom, replaceTo, 'end');
    editorTextarea.focus();
    editorTextarea.setSelectionRange(
      replaceFrom + selectStartOffset,
      replaceFrom + selectEndOffset
    );

    renderPreview(editorTextarea.value);
    scheduleAutoSave();
  }

  function showPostimagesError(message) {
    const { postimagesError } = getElements();
    if (!postimagesError) return;
    if (message) {
      postimagesError.textContent = message;
      postimagesError.classList.remove('hidden');
    } else {
      postimagesError.textContent = '';
      postimagesError.classList.add('hidden');
    }
  }

  function openPostimagesModal(prefillAlt) {
    const {
      editorTextarea,
      postimagesModal,
      postimagesAltInput,
      postimagesUrlInput
    } = getElements();

    if (!postimagesModal || !editorTextarea || editorTextarea.disabled) return;

    savedSelection = {
      start: editorTextarea.selectionStart,
      end: editorTextarea.selectionEnd
    };

    showPostimagesError('');
    if (postimagesAltInput) {
      postimagesAltInput.value = prefillAlt || '';
    }
    if (postimagesUrlInput) {
      postimagesUrlInput.value = '';
    }

    postimagesModal.classList.add('is-open');
    setTimeout(function () {
      if (postimagesUrlInput) {
        postimagesUrlInput.focus();
      }
    }, 50);
  }

  function closePostimagesModal() {
    const { postimagesModal, editorTextarea } = getElements();
    if (postimagesModal) {
      postimagesModal.classList.remove('is-open');
    }
    showPostimagesError('');
    if (editorTextarea && !editorTextarea.disabled) {
      editorTextarea.focus();
    }
  }

  function handlePostimagesSubmit(event) {
    event.preventDefault();

    const { editorTextarea, postimagesAltInput, postimagesUrlInput } = getElements();
    if (!editorTextarea || editorTextarea.disabled || !postimagesUrlInput) return;

    const imageUrl = postimagesUrlInput.value.trim();
    if (!/^https?:\/\/\S+$/i.test(imageUrl)) {
      showPostimagesError('Please enter a valid Direct Image URL starting with http:// or https://.');
      postimagesUrlInput.focus();
      return;
    }

    const altText = postimagesAltInput ? postimagesAltInput.value.trim() : '';
    const markdownImage = `![${altText}](${imageUrl})`;

    const insertStart = savedSelection.start;
    const insertEnd = savedSelection.end;

    editorTextarea.setRangeText(markdownImage, insertStart, insertEnd, 'end');
    renderPreview(editorTextarea.value);
    scheduleAutoSave();
    closePostimagesModal();

    const caretPos = insertStart + markdownImage.length;
    editorTextarea.setSelectionRange(caretPos, caretPos);
  }

  function isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name || '');
  }

  function hasClipboardImage(clipboardData) {
    if (!clipboardData) return false;
    if (clipboardData.files && clipboardData.files.length > 0) {
      if (Array.from(clipboardData.files).some(isImageFile)) {
        return true;
      }
    }
    if (clipboardData.items && clipboardData.items.length > 0) {
      return Array.from(clipboardData.items).some(function (item) {
        return item.kind === 'file' && item.type && item.type.startsWith('image/');
      });
    }
    return false;
  }

  function sanitizeFilename(rawTitle) {
    const cleaned = (rawTitle || 'untitled-document')
      .trim()
      .replace(/\.md$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return cleaned || 'document';
  }

  function handleExportMarkdown() {
    const { titleInput, editorTextarea } = getElements();
    if (!editorTextarea) return;

    const filename = `${sanitizeFilename(titleInput ? titleInput.value : '')}.md`;
    const blob = new Blob([editorTextarea.value], {
      type: 'text/markdown;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 0);
  }

  async function loadDocument() {
    const client = window.supabaseClient;
    if (!client) {
      showWorkspaceError('Supabase client is not initialized.');
      setSaveStatus('Error', 'badge-danger');
      setEditorEnabled(false);
      return;
    }

    const params = new URLSearchParams(window.location.search);
    docId = params.get('id');

    if (!docId) {
      showWorkspaceError('No document ID found in the URL. Open a document from the dashboard.');
      setSaveStatus('No document', 'badge-neutral');
      setEditorEnabled(false);
      return;
    }

    setSaveStatus('Loading...', 'badge-neutral');
    setEditorEnabled(false);

    const { data: doc, error } = await client
      .from('documents')
      .select('id, owner_id, title, content, is_public, chat_locked, updated_at, created_at')
      .eq('id', docId)
      .maybeSingle();

    if (error) {
      showWorkspaceError(error.message || 'Failed to load document.');
      setSaveStatus('Error', 'badge-danger');
      return;
    }

    if (!doc) {
      window.pairdocsDocumentUnavailable = true;
      window.dispatchEvent(new CustomEvent('pairdocs:document-unavailable'));
      showWorkspaceError('Document not found or you do not have permission to view it.');
      setSaveStatus('Unavailable', 'badge-danger');
      return;
    }

    const { titleInput, titleReadonly, editorTextarea } = getElements();
    const docTitle = doc.title || 'Untitled Document';
    const docContent = doc.content || '';

    if (titleInput) titleInput.value = docTitle;
    if (titleReadonly) titleReadonly.textContent = docTitle;
    if (editorTextarea) editorTextarea.value = docContent;

    document.title = `${docTitle} — PairDocs`;
    renderPreview(docContent);

    isDocumentLoaded = true;
    setEditorEnabled(true);
    setSaveStatus('All changes saved', 'badge-success');

    window.pairdocsCurrentDoc = doc;
    window.dispatchEvent(
      new CustomEvent('pairdocs:document-loaded', {
        detail: { doc: doc }
      })
    );
  }

  function initEditor() {
    if (window.marked && typeof window.marked.setOptions === 'function') {
      window.marked.setOptions({
        gfm: true,
        breaks: true
      });
    }

    const {
      titleInput,
      editorTextarea,
      toolbarBtns,
      exportBtn,
      toggleChatBtn,
      chatPane,
      postimagesModal,
      postimagesForm,
      closePostimagesBtn,
      cancelPostimagesBtn
    } = getElements();

    if (editorTextarea) {
      editorTextarea.addEventListener('input', function () {
        renderPreview(editorTextarea.value);
        scheduleAutoSave();
      });

      editorTextarea.addEventListener('paste', function (event) {
        if (hasClipboardImage(event.clipboardData)) {
          event.preventDefault();
          openPostimagesModal('');
        }
      });

      editorTextarea.addEventListener('dragover', function (event) {
        if (
          event.dataTransfer &&
          event.dataTransfer.types &&
          Array.from(event.dataTransfer.types).includes('Files')
        ) {
          event.preventDefault();
          editorTextarea.classList.add('is-drag-over');
        }
      });

      editorTextarea.addEventListener('dragleave', function () {
        editorTextarea.classList.remove('is-drag-over');
      });

      editorTextarea.addEventListener('drop', function (event) {
        editorTextarea.classList.remove('is-drag-over');
        const files = event.dataTransfer && event.dataTransfer.files;
        if (!files || files.length === 0) return;

        const imageFile = Array.from(files).find(isImageFile);
        if (imageFile) {
          event.preventDefault();
          const suggestedAlt = (imageFile.name || '').replace(/\.[^.]+$/, '');
          openPostimagesModal(suggestedAlt);
        }
      });
    }

    if (postimagesForm) {
      postimagesForm.addEventListener('submit', handlePostimagesSubmit);
    }

    if (closePostimagesBtn) {
      closePostimagesBtn.addEventListener('click', closePostimagesModal);
    }

    if (cancelPostimagesBtn) {
      cancelPostimagesBtn.addEventListener('click', closePostimagesModal);
    }

    if (postimagesModal) {
      postimagesModal.addEventListener('click', function (event) {
        if (event.target === postimagesModal) {
          closePostimagesModal();
        }
      });

      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && postimagesModal.classList.contains('is-open')) {
          closePostimagesModal();
        }
      });
    }

    if (titleInput) {
      titleInput.addEventListener('input', function () {
        scheduleAutoSave();
      });
    }

    toolbarBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyMarkdownFormat(btn.getAttribute('data-md-action'));
      });
    });

    if (exportBtn) {
      exportBtn.addEventListener('click', handleExportMarkdown);
    }

    window.PairDocsEditor = {
      renderPreview: renderPreview,
      getContent: function () {
        return editorTextarea ? editorTextarea.value : '';
      },
      setContent: function (nextContent) {
        if (!editorTextarea) return;
        editorTextarea.value = nextContent;
        renderPreview(nextContent);
      },
      setTitle: function (nextTitle) {
        if (titleInput) titleInput.value = nextTitle;
        if (titleReadonly) titleReadonly.textContent = nextTitle || 'Untitled Document';
        document.title = `${nextTitle || 'Untitled Document'} — PairDocs`;
      },
      setReadOnly: function (readOnly) {
        isReadOnlyMode = Boolean(readOnly);
        setEditorEnabled(!isReadOnlyMode);
      },
      applyRemoteUpdate: function (updatedDoc) {
        if (!updatedDoc || hasPendingLocalChanges) return;

        if (
          typeof updatedDoc.title === 'string' &&
          titleInput &&
          updatedDoc.title !== titleInput.value
        ) {
          titleInput.value = updatedDoc.title;
          if (titleReadonly) titleReadonly.textContent = updatedDoc.title || 'Untitled Document';
          document.title = `${updatedDoc.title || 'Untitled Document'} — PairDocs`;
        }

        if (
          typeof updatedDoc.content === 'string' &&
          editorTextarea &&
          updatedDoc.content !== editorTextarea.value
        ) {
          const prevStart = editorTextarea.selectionStart;
          const prevEnd = editorTextarea.selectionEnd;
          const prevScroll = editorTextarea.scrollTop;

          editorTextarea.value = updatedDoc.content;
          renderPreview(updatedDoc.content);

          const clampedStart = Math.min(prevStart, updatedDoc.content.length);
          const clampedEnd = Math.min(prevEnd, updatedDoc.content.length);
          editorTextarea.setSelectionRange(clampedStart, clampedEnd);
          editorTextarea.scrollTop = prevScroll;
        }
      }
    };

    loadDocument();
  }

  document.addEventListener('DOMContentLoaded', initEditor);
})();
