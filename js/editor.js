/**
 * PairDocs — Word-Style WYSIWYG Editor (Selection/Range APIs, Ribbon, Typing Shortcuts & 600ms Autosave)
 */
(function () {
  'use strict';

  const AUTOSAVE_DELAY_MS = 600;
  const UI_SYNC_DELAY_MS = 220;
  const MAX_HISTORY = 60;

  let docId = null;
  let autoSaveTimer = null;
  let uiSyncTimer = null;
  let saveSeq = 0;
  let isDocumentLoaded = false;
  let isReadOnlyMode = false;
  let hasPendingLocalChanges = false;
  let savedSelection = null;
  let editingLinkEl = null;
  let editingImageEl = null;

  // Snapshot undo/redo stack for programmatic Range/DOM edits
  let historyStack = [];
  let historyIndex = -1;
  let isRestoringHistory = false;

  function getElements() {
    return {
      titleInput: document.getElementById('doc-title-input'),
      titleReadonly: document.getElementById('doc-title-readonly'),
      pageEl: document.getElementById('editor-page'),
      saveStatusBadge: document.getElementById('save-status-badge'),
      exportBtn: document.getElementById('export-md-btn'),
      errorBar: document.getElementById('workspace-error-bar'),
      errorText: document.getElementById('workspace-error-text'),
      styleSelect: document.getElementById('ribbon-style-select'),
      ribbonBtns: document.querySelectorAll('#ribbon-bar [data-cmd]'),
      postimagesModal: document.getElementById('postimages-modal'),
      postimagesForm: document.getElementById('postimages-form'),
      postimagesAltInput: document.getElementById('postimages-alt-input'),
      postimagesUrlInput: document.getElementById('postimages-url-input'),
      postimagesError: document.getElementById('postimages-error'),
      closePostimagesBtn: document.getElementById('close-postimages-modal-btn'),
      cancelPostimagesBtn: document.getElementById('cancel-postimages-modal-btn'),
      linkModal: document.getElementById('link-modal'),
      linkForm: document.getElementById('link-form'),
      linkTextInput: document.getElementById('link-text-input'),
      linkUrlInput: document.getElementById('link-url-input'),
      linkModalError: document.getElementById('link-modal-error'),
      closeLinkBtn: document.getElementById('close-link-modal-btn'),
      cancelLinkBtn: document.getElementById('cancel-link-modal-btn'),
      altModal: document.getElementById('alt-modal'),
      altForm: document.getElementById('alt-form'),
      altTextInput: document.getElementById('alt-text-input'),
      closeAltBtn: document.getElementById('close-alt-modal-btn'),
      cancelAltBtn: document.getElementById('cancel-alt-modal-btn')
    };
  }

  /* ========================================================================
     Status, Errors & Read-Only State
     ======================================================================== */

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
    const { titleInput, pageEl, exportBtn, styleSelect, ribbonBtns } = getElements();
    if (titleInput) titleInput.disabled = !enabled;
    if (pageEl) {
      pageEl.setAttribute('contenteditable', enabled ? 'true' : 'false');
      pageEl.querySelectorAll('input[type="checkbox"]').forEach(function (cb) {
        cb.disabled = !enabled;
      });
    }
    if (exportBtn) exportBtn.disabled = !isDocumentLoaded;
    if (styleSelect) styleSelect.disabled = !enabled;
    ribbonBtns.forEach(function (btn) {
      btn.disabled = !enabled;
    });
  }

  function getMarkdown() {
    const { pageEl } = getElements();
    if (!pageEl || !window.PairDocsMarkdown) return '';
    return window.PairDocsMarkdown.htmlToMd(pageEl);
  }

  function ensureNonEmptyPage() {
    const { pageEl } = getElements();
    if (!pageEl) return;
    if (!pageEl.innerHTML.trim() || pageEl.innerHTML === '<br>') {
      pageEl.innerHTML = '<p><br></p>';
    }
  }

  /* ========================================================================
     Undo / Redo (Custom Snapshot Stack + Isolated Native Fallback)
     ======================================================================== */

  function execNativeHistory(command) {
    // Isolated fallback for browser-native contenteditable undo/redo stack
    if (typeof document.execCommand === 'function') {
      try {
        return document.execCommand(command, false, null);
      } catch (_e) {
        return false;
      }
    }
    return false;
  }

  function recordHistorySnapshot() {
    const { pageEl } = getElements();
    if (!pageEl || isRestoringHistory) return;
    const html = pageEl.innerHTML;
    if (historyIndex >= 0 && historyStack[historyIndex] === html) return;

    historyStack = historyStack.slice(0, historyIndex + 1);
    historyStack.push(html);
    if (historyStack.length > MAX_HISTORY) {
      historyStack.shift();
    }
    historyIndex = historyStack.length - 1;
  }

  function performUndo() {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;
    if (historyIndex > 0) {
      isRestoringHistory = true;
      historyIndex--;
      pageEl.innerHTML = historyStack[historyIndex];
      isRestoringHistory = false;
      onDocumentEdited(true);
      return;
    }
    execNativeHistory('undo');
    onDocumentEdited(true);
  }

  function performRedo() {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;
    if (historyIndex < historyStack.length - 1) {
      isRestoringHistory = true;
      historyIndex++;
      pageEl.innerHTML = historyStack[historyIndex];
      isRestoringHistory = false;
      onDocumentEdited(true);
      return;
    }
    execNativeHistory('redo');
    onDocumentEdited(true);
  }

  /* ========================================================================
     Selection & Range Helpers
     ======================================================================== */

  function getEditorSelectionRange() {
    const { pageEl } = getElements();
    const sel = window.getSelection();
    if (!pageEl || !sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!pageEl.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  function saveCurrentSelection() {
    const range = getEditorSelectionRange();
    if (range) {
      savedSelection = range.cloneRange();
    }
  }

  function restoreSavedSelection() {
    const { pageEl } = getElements();
    if (!pageEl) return null;
    pageEl.focus();
    const sel = window.getSelection();
    if (savedSelection && pageEl.contains(savedSelection.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedSelection);
      return savedSelection;
    }
    const fallbackRange = document.createRange();
    fallbackRange.selectNodeContents(pageEl);
    fallbackRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallbackRange);
    return fallbackRange;
  }

  function setCaretAt(node, offset) {
    const sel = window.getSelection();
    if (!sel || !node) return;
    const range = document.createRange();
    try {
      range.setStart(node, offset);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (_e) {
      range.selectNodeContents(node);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }

  function findClosestAncestor(node, tagNames) {
    const { pageEl } = getElements();
    const set = new Set(Array.isArray(tagNames) ? tagNames : [tagNames]);
    let cur = node && node.nodeType === 3 ? node.parentElement : node;
    while (cur && cur !== pageEl) {
      if (cur.tagName && set.has(cur.tagName.toLowerCase())) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function getCurrentBlock(range) {
    const { pageEl } = getElements();
    if (!pageEl || !range) return null;
    let cur =
      range.startContainer.nodeType === 3
        ? range.startContainer.parentElement
        : range.startContainer;

    while (cur && cur !== pageEl && cur.parentElement !== pageEl) {
      if (
        cur.parentElement &&
        cur.parentElement.tagName &&
        cur.parentElement.tagName.toLowerCase() === 'blockquote'
      ) {
        return cur;
      }
      if (cur.tagName && cur.tagName.toLowerCase() === 'li') {
        return cur;
      }
      cur = cur.parentElement;
    }
    return cur && cur !== pageEl ? cur : null;
  }

  function unwrapElement(el) {
    if (!el || !el.parentNode) return;
    const parent = el.parentNode;
    const firstChild = el.firstChild;
    while (el.firstChild) {
      parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
    return firstChild;
  }

  /* ========================================================================
     Formatting Commands (Pure Selection / Range DOM Manipulation)
     ======================================================================== */

  function toggleInlineTag(tagName, aliases) {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    const matchTags = [tagName].concat(aliases || []);
    const existing = findClosestAncestor(range.commonAncestorContainer, matchTags);

    recordHistorySnapshot();

    if (existing) {
      // Unwrap inline element while preserving selection/caret
      const sel = window.getSelection();
      const wasCollapsed = range.collapsed;
      const textContent = existing.textContent;
      const parent = existing.parentNode;
      const anchorNode = unwrapElement(existing);
      if (parent) parent.normalize();

      if (!wasCollapsed && anchorNode) {
        const nextRange = document.createRange();
        nextRange.selectNodeContents(anchorNode.nodeType === 3 ? anchorNode : parent);
        if (anchorNode.nodeType === 3) {
          nextRange.setStart(anchorNode, 0);
          nextRange.setEnd(anchorNode, Math.min(textContent.length, anchorNode.nodeValue.length));
        }
        sel.removeAllRanges();
        sel.addRange(nextRange);
      } else if (anchorNode) {
        setCaretAt(anchorNode, anchorNode.nodeType === 3 ? anchorNode.nodeValue.length : 0);
      }
    } else if (range.collapsed) {
      const wrapper = document.createElement(tagName);
      const zwsp = document.createTextNode('\u200B');
      wrapper.appendChild(zwsp);
      range.insertNode(wrapper);
      setCaretAt(zwsp, 1);
    } else {
      const wrapper = document.createElement(tagName);
      const fragment = range.extractContents();
      wrapper.appendChild(fragment);
      range.insertNode(wrapper);

      const sel = window.getSelection();
      const newRange = document.createRange();
      newRange.selectNodeContents(wrapper);
      sel.removeAllRanges();
      sel.addRange(newRange);
    }

    onDocumentEdited();
  }

  function convertBlockStyle(styleKey) {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    recordHistorySnapshot();

    let block = getCurrentBlock(range);
    if (!block) {
      const p = document.createElement('p');
      p.innerHTML = '<br>';
      pageEl.appendChild(p);
      block = p;
    }

    // If inside a blockquote and switching out of quote, replace the blockquote
    const parentQuote = findClosestAncestor(block, 'blockquote');
    if (parentQuote && styleKey !== 'quote') {
      block = parentQuote;
    }

    // If inside a list item, extract into a standalone block after or replace simple list
    if (block.tagName.toLowerCase() === 'li') {
      const text = block.querySelector('.task-text')
        ? block.querySelector('.task-text').innerHTML
        : block.innerHTML;
      const list = block.parentElement;
      const newBlock = createBlockElement(styleKey, text);
      if (list && list.parentElement) {
        if (list.children.length === 1) {
          list.parentElement.replaceChild(newBlock, list);
        } else {
          list.parentElement.insertBefore(newBlock, list.nextSibling);
          block.remove();
        }
        placeCaretInBlock(newBlock);
        onDocumentEdited();
        return;
      }
    }

    const innerHtml =
      block.tagName.toLowerCase() === 'blockquote'
        ? block.textContent || ''
        : block.tagName.toLowerCase() === 'pre'
        ? escapeHtml(block.textContent || '')
        : block.innerHTML;

    const replacement = createBlockElement(styleKey, innerHtml);
    block.parentNode.replaceChild(replacement, block);
    placeCaretInBlock(replacement);
    onDocumentEdited();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function createBlockElement(styleKey, innerHtml) {
    if (styleKey === 'quote') {
      const bq = document.createElement('blockquote');
      const p = document.createElement('p');
      p.innerHTML = innerHtml || '<br>';
      bq.appendChild(p);
      return bq;
    }
    if (styleKey === 'code') {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      const tmp = document.createElement('div');
      tmp.innerHTML = innerHtml || '';
      code.textContent = tmp.textContent || '';
      if (!code.textContent) code.appendChild(document.createTextNode('\n'));
      pre.appendChild(code);
      return pre;
    }
    const tagMap = { normal: 'p', h1: 'h1', h2: 'h2', h3: 'h3' };
    const el = document.createElement(tagMap[styleKey] || 'p');
    el.innerHTML = innerHtml || '<br>';
    return el;
  }

  function placeCaretInBlock(block) {
    if (!block) return;
    const target =
      block.tagName.toLowerCase() === 'blockquote'
        ? block.querySelector('p') || block
        : block.tagName.toLowerCase() === 'pre'
        ? block.querySelector('code') || block
        : block;
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function toggleList(listKind) {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    recordHistorySnapshot();

    const currentLi = findClosestAncestor(range.startContainer, 'li');
    if (currentLi) {
      const parentList = currentLi.parentElement;
      const currentKind = parentList.classList.contains('task-list')
        ? 'task'
        : parentList.tagName.toLowerCase();

      if (currentKind === listKind) {
        // Toggle off: convert li back to <p>
        const p = document.createElement('p');
        const taskSpan = currentLi.querySelector('.task-text');
        p.innerHTML = taskSpan ? taskSpan.innerHTML : currentLi.innerHTML;
        if (!p.innerHTML.trim()) p.innerHTML = '<br>';

        if (parentList.children.length === 1) {
          parentList.parentNode.replaceChild(p, parentList);
        } else {
          parentList.parentNode.insertBefore(p, parentList.nextSibling);
          currentLi.remove();
        }
        placeCaretInBlock(p);
        onDocumentEdited();
        return;
      }

      // Switch list type in-place
      const newList = document.createElement(listKind === 'ol' ? 'ol' : 'ul');
      if (listKind === 'task') newList.className = 'task-list';

      Array.from(parentList.children).forEach(function (li) {
        if (li.tagName.toLowerCase() !== 'li') return;
        const textSpan = li.querySelector('.task-text');
        const contentHtml = textSpan ? textSpan.innerHTML : li.innerHTML;
        newList.appendChild(buildListItem(listKind, contentHtml, false));
      });

      parentList.parentNode.replaceChild(newList, parentList);
      const firstText = newList.querySelector('.task-text, li');
      placeCaretInBlock(firstText);
      onDocumentEdited();
      return;
    }

    const block = getCurrentBlock(range);
    const contentHtml = block && block.tagName.toLowerCase() !== 'hr' ? block.innerHTML : '<br>';
    const newList = document.createElement(listKind === 'ol' ? 'ol' : 'ul');
    if (listKind === 'task') newList.className = 'task-list';
    const newLi = buildListItem(listKind, contentHtml, false);
    newList.appendChild(newLi);

    if (block && block.parentNode) {
      block.parentNode.replaceChild(newList, block);
    } else {
      pageEl.appendChild(newList);
    }

    const caretTarget = newLi.querySelector('.task-text') || newLi;
    placeCaretInBlock(caretTarget);
    onDocumentEdited();
  }

  function buildListItem(listKind, innerHtml, checked) {
    const li = document.createElement('li');
    if (listKind === 'task') {
      li.className = checked ? 'task-item is-checked' : 'task-item';
      li.setAttribute('data-task', 'true');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      if (checked) cb.checked = true;
      const span = document.createElement('span');
      span.className = 'task-text';
      span.innerHTML = innerHtml && innerHtml !== '<br>' ? innerHtml : '<br>';
      li.appendChild(cb);
      li.appendChild(span);
    } else {
      li.innerHTML = innerHtml || '<br>';
    }
    return li;
  }

  function insertTableAtCursor() {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    recordHistorySnapshot();

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headerTr = document.createElement('tr');
    ['Column 1', 'Column 2', 'Column 3'].forEach(function (label) {
      const th = document.createElement('th');
      th.textContent = label;
      headerTr.appendChild(th);
    });
    thead.appendChild(headerTr);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (let r = 0; r < 2; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < 3; c++) {
        const td = document.createElement('td');
        td.innerHTML = '<br>';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    const afterP = document.createElement('p');
    afterP.innerHTML = '<br>';

    const block = getCurrentBlock(range);
    if (block && block.parentNode === pageEl) {
      pageEl.insertBefore(table, block.nextSibling);
      pageEl.insertBefore(afterP, table.nextSibling);
    } else {
      pageEl.appendChild(table);
      pageEl.appendChild(afterP);
    }

    const firstTh = table.querySelector('th');
    if (firstTh) placeCaretInBlock(firstTh);
    onDocumentEdited();
  }

  function insertDividerAtCursor() {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    recordHistorySnapshot();

    const hr = document.createElement('hr');
    const nextP = document.createElement('p');
    nextP.innerHTML = '<br>';

    const block = getCurrentBlock(range);
    if (block && block.parentNode === pageEl) {
      pageEl.insertBefore(hr, block.nextSibling);
      pageEl.insertBefore(nextP, hr.nextSibling);
    } else {
      pageEl.appendChild(hr);
      pageEl.appendChild(nextP);
    }

    placeCaretInBlock(nextP);
    onDocumentEdited();
  }

  function clearFormatting() {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const range = getEditorSelectionRange() || restoreSavedSelection();
    if (!range) return;

    recordHistorySnapshot();

    const inlineTags = ['strong', 'b', 'em', 'i', 'u', 'del', 's', 'strike', 'code', 'mark', 'a'];
    if (range.collapsed) {
      let inlineAncestor = findClosestAncestor(range.startContainer, inlineTags);
      while (inlineAncestor) {
        unwrapElement(inlineAncestor);
        inlineAncestor = findClosestAncestor(range.startContainer, inlineTags);
      }
      const block = getCurrentBlock(range);
      if (block && /^h[1-6]$/.test(block.tagName.toLowerCase())) {
        const p = document.createElement('p');
        p.textContent = block.textContent || '';
        if (!p.textContent) p.innerHTML = '<br>';
        block.parentNode.replaceChild(p, block);
        placeCaretInBlock(p);
      }
    } else {
      const plainText = range.toString();
      range.deleteContents();
      const txtNode = document.createTextNode(plainText);
      range.insertNode(txtNode);
      const sel = window.getSelection();
      const nextRange = document.createRange();
      nextRange.selectNodeContents(txtNode);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }

    onDocumentEdited();
  }

  /* ========================================================================
     Link, Alt Text & Postimages Modals
     ======================================================================== */

  function openLinkModal(existingAnchor) {
    const { linkModal, linkTextInput, linkUrlInput, linkModalError } = getElements();
    if (!linkModal || isReadOnlyMode) return;

    saveCurrentSelection();
    const range = getEditorSelectionRange();
    editingLinkEl = existingAnchor || (range ? findClosestAncestor(range.startContainer, 'a') : null);

    if (linkModalError) {
      linkModalError.textContent = '';
      linkModalError.classList.add('hidden');
    }

    if (editingLinkEl) {
      if (linkTextInput) linkTextInput.value = editingLinkEl.textContent || '';
      if (linkUrlInput) linkUrlInput.value = editingLinkEl.getAttribute('href') || '';
    } else {
      if (linkTextInput) linkTextInput.value = range ? range.toString() : '';
      if (linkUrlInput) linkUrlInput.value = '';
    }

    linkModal.classList.add('is-open');
    setTimeout(function () {
      if (linkUrlInput) linkUrlInput.focus();
    }, 40);
  }

  function closeLinkModal() {
    const { linkModal, pageEl } = getElements();
    editingLinkEl = null;
    if (linkModal) linkModal.classList.remove('is-open');
    if (pageEl && !isReadOnlyMode) pageEl.focus();
  }

  function handleLinkSubmit(event) {
    event.preventDefault();
    const { linkTextInput, linkUrlInput, linkModalError } = getElements();
    if (!linkUrlInput || isReadOnlyMode) return;

    const rawUrl = linkUrlInput.value.trim();
    if (!/^(https?:\/\/|mailto:|#|\/)/i.test(rawUrl)) {
      if (linkModalError) {
        linkModalError.textContent = 'Enter a valid URL starting with https://, http://, mailto:, /, or #.';
        linkModalError.classList.remove('hidden');
      }
      return;
    }

    const label = (linkTextInput ? linkTextInput.value.trim() : '') || rawUrl;
    recordHistorySnapshot();

    if (editingLinkEl) {
      editingLinkEl.setAttribute('href', rawUrl);
      editingLinkEl.textContent = label;
    } else {
      const range = restoreSavedSelection();
      if (range) {
        range.deleteContents();
        const a = document.createElement('a');
        a.href = rawUrl;
        a.textContent = label;
        range.insertNode(a);

        const sel = window.getSelection();
        const after = document.createRange();
        after.setStartAfter(a);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
    }

    closeLinkModal();
    onDocumentEdited();
  }

  function openAltModal(imgEl) {
    const { altModal, altTextInput } = getElements();
    if (!altModal || !imgEl || isReadOnlyMode) return;
    editingImageEl = imgEl;
    if (altTextInput) altTextInput.value = imgEl.getAttribute('alt') || '';
    altModal.classList.add('is-open');
    setTimeout(function () {
      if (altTextInput) altTextInput.focus();
    }, 40);
  }

  function closeAltModal() {
    const { altModal, pageEl } = getElements();
    editingImageEl = null;
    if (altModal) altModal.classList.remove('is-open');
    if (pageEl && !isReadOnlyMode) pageEl.focus();
  }

  function handleAltSubmit(event) {
    event.preventDefault();
    const { altTextInput } = getElements();
    if (!editingImageEl || isReadOnlyMode) return;
    recordHistorySnapshot();
    editingImageEl.setAttribute('alt', altTextInput ? altTextInput.value.trim() : '');
    closeAltModal();
    onDocumentEdited();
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
    const { postimagesModal, postimagesAltInput, postimagesUrlInput } = getElements();
    if (!postimagesModal || isReadOnlyMode) return;

    saveCurrentSelection();
    showPostimagesError('');
    if (postimagesAltInput) postimagesAltInput.value = prefillAlt || '';
    if (postimagesUrlInput) postimagesUrlInput.value = '';

    postimagesModal.classList.add('is-open');
    setTimeout(function () {
      if (postimagesUrlInput) postimagesUrlInput.focus();
    }, 40);
  }

  function closePostimagesModal() {
    const { postimagesModal, pageEl } = getElements();
    if (postimagesModal) postimagesModal.classList.remove('is-open');
    showPostimagesError('');
    if (pageEl && !isReadOnlyMode) pageEl.focus();
  }

  function handlePostimagesSubmit(event) {
    event.preventDefault();
    const { pageEl, postimagesAltInput, postimagesUrlInput } = getElements();
    if (!pageEl || !postimagesUrlInput || isReadOnlyMode) return;

    const imageUrl = postimagesUrlInput.value.trim();
    if (!/^https?:\/\/\S+$/i.test(imageUrl)) {
      showPostimagesError('Please enter a valid Direct Image URL starting with http:// or https://.');
      postimagesUrlInput.focus();
      return;
    }

    const altText = postimagesAltInput ? postimagesAltInput.value.trim() : '';
    recordHistorySnapshot();

    const range = restoreSavedSelection();
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = altText;

    if (range) {
      const block = getCurrentBlock(range);
      if (block && block.parentNode === pageEl) {
        const p = document.createElement('p');
        p.appendChild(img);
        pageEl.insertBefore(p, block.nextSibling);
      } else {
        range.insertNode(img);
      }
    } else {
      const p = document.createElement('p');
      p.appendChild(img);
      pageEl.appendChild(p);
    }

    closePostimagesModal();
    onDocumentEdited();
  }

  function isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name || '');
  }

  function hasClipboardImage(clipboardData) {
    if (!clipboardData) return false;
    if (clipboardData.files && clipboardData.files.length > 0) {
      if (Array.from(clipboardData.files).some(isImageFile)) return true;
    }
    if (clipboardData.items && clipboardData.items.length > 0) {
      return Array.from(clipboardData.items).some(function (item) {
        return item.kind === 'file' && item.type && item.type.startsWith('image/');
      });
    }
    return false;
  }

  /* ========================================================================
     Paste Sanitization & Markdown Typing Shortcuts
     ======================================================================== */

  function insertSanitizedHtmlAtRange(cleanHtml, range) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(cleanHtml, 'text/html');
    const frag = document.createDocumentFragment();
    let lastInserted = null;

    while (doc.body.firstChild) {
      lastInserted = doc.body.firstChild;
      frag.appendChild(lastInserted);
    }

    range.deleteContents();
    range.insertNode(frag);

    if (lastInserted) {
      const sel = window.getSelection();
      const after = document.createRange();
      after.setStartAfter(lastInserted);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }
  }

  function handlePaste(event) {
    const { pageEl } = getElements();
    const cb = event.clipboardData;
    if (!pageEl || isReadOnlyMode) {
      if (isReadOnlyMode && cb && hasClipboardImage(cb)) {
        event.preventDefault();
      }
      return;
    }

    if (!cb) return;

    if (hasClipboardImage(cb)) {
      event.preventDefault();
      openPostimagesModal('');
      return;
    }

    const htmlData = cb.getData('text/html');
    const plainData = cb.getData('text/plain');
    const range = getEditorSelectionRange();
    if (!range) return;

    if (htmlData && window.PairDocsMarkdown) {
      event.preventDefault();
      const cleanHtml = window.PairDocsMarkdown.sanitizePastedHtml(htmlData);
      if (cleanHtml) {
        recordHistorySnapshot();
        insertSanitizedHtmlAtRange(cleanHtml, range);
        ensureNonEmptyPage();
        onDocumentEdited();
        return;
      }
    }

    if (plainData) {
      event.preventDefault();
      recordHistorySnapshot();
      range.deleteContents();
      const lines = plainData.replace(/\r\n?/g, '\n').split('\n');
      if (lines.length === 1) {
        const textNode = document.createTextNode(lines[0]);
        range.insertNode(textNode);
        setCaretAt(textNode, lines[0].length);
      } else {
        const frag = document.createDocumentFragment();
        let lastNode = null;
        lines.forEach(function (line, idx) {
          if (idx > 0) frag.appendChild(document.createElement('br'));
          lastNode = document.createTextNode(line);
          frag.appendChild(lastNode);
        });
        range.insertNode(frag);
        if (lastNode) setCaretAt(lastNode, lastNode.nodeValue.length);
      }
      onDocumentEdited();
    }
  }

  function tryConvertTypingShortcut(triggerKey) {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return false;

    const range = getEditorSelectionRange();
    if (!range || !range.collapsed) return false;

    const block = getCurrentBlock(range);
    if (!block) return false;
    const tag = block.tagName.toLowerCase();
    if (tag !== 'p' && tag !== 'div') return false;

    const measure = document.createRange();
    measure.selectNodeContents(block);
    measure.setEnd(range.startContainer, range.startOffset);
    const before = measure.toString().replace(/\u00a0/g, ' ');

    if (triggerKey === 'Enter' && before.trim() === '---') {
      recordHistorySnapshot();
      const hr = document.createElement('hr');
      const nextP = document.createElement('p');
      nextP.innerHTML = '<br>';
      block.parentNode.insertBefore(hr, block);
      block.parentNode.replaceChild(nextP, block);
      placeCaretInBlock(nextP);
      onDocumentEdited();
      return true;
    }

    if (triggerKey !== ' ') return false;

    // Remove the matched prefix from the block and convert block
    const remainderRange = document.createRange();
    remainderRange.setStart(range.startContainer, range.startOffset);
    remainderRange.setEnd(block, block.childNodes.length);
    const trailingFragment = remainderRange.extractContents();
    const tmp = document.createElement('div');
    tmp.appendChild(trailingFragment);
    const trailingHtml = tmp.innerHTML.trim();

    if (before === '#') {
      return applyShortcutBlock(block, 'h1', trailingHtml);
    }
    if (before === '##') {
      return applyShortcutBlock(block, 'h2', trailingHtml);
    }
    if (before === '###') {
      return applyShortcutBlock(block, 'h3', trailingHtml);
    }
    if (before === '-' || before === '*') {
      return applyShortcutList(block, 'ul', trailingHtml);
    }
    if (before === '1.') {
      return applyShortcutList(block, 'ol', trailingHtml);
    }
    if (before === '>') {
      return applyShortcutBlock(block, 'quote', trailingHtml);
    }
    if (before === '[]' || before === '[ ]') {
      return applyShortcutList(block, 'task', trailingHtml);
    }
    if (before === '---') {
      recordHistorySnapshot();
      const hr = document.createElement('hr');
      const nextP = document.createElement('p');
      nextP.innerHTML = trailingHtml || '<br>';
      block.parentNode.insertBefore(hr, block);
      block.parentNode.replaceChild(nextP, block);
      placeCaretInBlock(nextP);
      onDocumentEdited();
      return true;
    }

    return false;
  }

  function applyShortcutBlock(block, styleKey, trailingHtml) {
    recordHistorySnapshot();
    const newBlock = createBlockElement(styleKey, trailingHtml || '<br>');
    block.parentNode.replaceChild(newBlock, block);
    placeCaretInBlock(newBlock);
    onDocumentEdited();
    return true;
  }

  function applyShortcutList(block, listKind, trailingHtml) {
    recordHistorySnapshot();
    const list = document.createElement(listKind === 'ol' ? 'ol' : 'ul');
    if (listKind === 'task') list.className = 'task-list';
    const li = buildListItem(listKind, trailingHtml || '<br>', false);
    list.appendChild(li);
    block.parentNode.replaceChild(list, block);
    placeCaretInBlock(li.querySelector('.task-text') || li);
    onDocumentEdited();
    return true;
  }

  function handleListIndent(outdent) {
    const range = getEditorSelectionRange();
    if (!range) return false;
    const li = findClosestAncestor(range.startContainer, 'li');
    if (!li) return false;

    const parentList = li.parentElement;
    if (!parentList) return false;

    recordHistorySnapshot();

    if (!outdent) {
      const prevLi = li.previousElementSibling;
      if (!prevLi) return true;
      const listTag = parentList.tagName.toLowerCase();
      let nested = prevLi.querySelector(`:scope > ${listTag}`);
      if (!nested) {
        nested = document.createElement(listTag);
        if (parentList.classList.contains('task-list')) nested.className = 'task-list';
        prevLi.appendChild(nested);
      }
      nested.appendChild(li);
    } else {
      const grandLi = parentList.parentElement && parentList.parentElement.closest('li');
      if (!grandLi || !grandLi.parentElement) return true;
      grandLi.parentElement.insertBefore(li, grandLi.nextSibling);
      if (parentList.children.length === 0) parentList.remove();
    }

    placeCaretInBlock(li.querySelector('.task-text') || li);
    onDocumentEdited();
    return true;
  }

  function handleKeyDown(event) {
    const { pageEl } = getElements();
    if (!pageEl || isReadOnlyMode) return;

    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (mod && !event.altKey) {
      if (key === 'b') {
        event.preventDefault();
        toggleInlineTag('strong', ['b']);
        return;
      }
      if (key === 'i') {
        event.preventDefault();
        toggleInlineTag('em', ['i']);
        return;
      }
      if (key === 'u') {
        event.preventDefault();
        toggleInlineTag('u');
        return;
      }
      if (key === 'e') {
        event.preventDefault();
        toggleInlineTag('code');
        return;
      }
      if (event.shiftKey && key === 'x') {
        event.preventDefault();
        toggleInlineTag('del', ['s', 'strike']);
        return;
      }
      if (key === 'k') {
        event.preventDefault();
        openLinkModal(null);
        return;
      }
      if (key === '\\') {
        event.preventDefault();
        clearFormatting();
        return;
      }
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        performUndo();
        return;
      }
      if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        performRedo();
        return;
      }
    }

    if (event.key === 'Tab') {
      if (handleListIndent(event.shiftKey)) {
        event.preventDefault();
        return;
      }
    }

    if (event.key === ' ' || event.key === 'Enter') {
      if (tryConvertTypingShortcut(event.key)) {
        event.preventDefault();
        return;
      }
    }

    // Handle Enter inside task list items cleanly
    if (event.key === 'Enter' && !event.shiftKey) {
      const range = getEditorSelectionRange();
      const li = range ? findClosestAncestor(range.startContainer, 'li') : null;
      if (li && li.classList.contains('task-item')) {
        event.preventDefault();
        recordHistorySnapshot();
        const textSpan = li.querySelector('.task-text');
        const text = textSpan ? textSpan.textContent.trim() : '';
        if (!text) {
          // Empty task item exits list into paragraph
          const p = document.createElement('p');
          p.innerHTML = '<br>';
          const list = li.parentElement;
          list.parentNode.insertBefore(p, list.nextSibling);
          li.remove();
          if (list.children.length === 0) list.remove();
          placeCaretInBlock(p);
        } else {
          const nextLi = buildListItem('task', '<br>', false);
          li.parentNode.insertBefore(nextLi, li.nextSibling);
          placeCaretInBlock(nextLi.querySelector('.task-text'));
        }
        onDocumentEdited();
        return;
      }
    }
  }

  /* ========================================================================
     Active Ribbon State Tracking
     ======================================================================== */

  function updateRibbonActiveState() {
    const { pageEl, styleSelect, ribbonBtns } = getElements();
    if (!pageEl) return;

    const range = getEditorSelectionRange();
    if (!range) return;

    const activeState = {
      bold: Boolean(findClosestAncestor(range.startContainer, ['strong', 'b'])),
      italic: Boolean(findClosestAncestor(range.startContainer, ['em', 'i'])),
      underline: Boolean(findClosestAncestor(range.startContainer, 'u')),
      strike: Boolean(findClosestAncestor(range.startContainer, ['del', 's', 'strike'])),
      code: Boolean(findClosestAncestor(range.startContainer, 'code') && !findClosestAncestor(range.startContainer, 'pre')),
      ul: false,
      ol: false,
      task: false,
      quote: Boolean(findClosestAncestor(range.startContainer, 'blockquote'))
    };

    const li = findClosestAncestor(range.startContainer, 'li');
    if (li && li.parentElement) {
      if (li.parentElement.classList.contains('task-list')) activeState.task = true;
      else if (li.parentElement.tagName.toLowerCase() === 'ol') activeState.ol = true;
      else activeState.ul = true;
    }

    ribbonBtns.forEach(function (btn) {
      const cmd = btn.getAttribute('data-cmd');
      if (Object.prototype.hasOwnProperty.call(activeState, cmd)) {
        const isActive = activeState[cmd];
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    });

    if (styleSelect) {
      let styleValue = 'normal';
      if (findClosestAncestor(range.startContainer, 'h1')) styleValue = 'h1';
      else if (findClosestAncestor(range.startContainer, 'h2')) styleValue = 'h2';
      else if (findClosestAncestor(range.startContainer, 'h3')) styleValue = 'h3';
      else if (findClosestAncestor(range.startContainer, 'pre')) styleValue = 'code';
      else if (findClosestAncestor(range.startContainer, 'blockquote')) styleValue = 'quote';
      styleSelect.value = styleValue;
    }
  }

  /* ========================================================================
     Autosave (600ms debounce) & UI Sync (Debounced Markdown Conversion)
     ======================================================================== */

  async function saveDocument(seq) {
    const client = window.supabaseClient;
    const { titleInput, titleReadonly } = getElements();
    if (!client || !docId || !isDocumentLoaded || isReadOnlyMode || !titleInput) return;

    const title = titleInput.value.trim() || 'Untitled Document';
    const content = getMarkdown();
    const updatedAt = new Date().toISOString();

    setSaveStatus('Saving…', 'badge-warning');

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
      const msg = error.message || 'Unable to save changes.';
      showWorkspaceError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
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
    setSaveStatus('Saving…', 'badge-warning');

    autoSaveTimer = setTimeout(function () {
      saveDocument(seq);
    }, AUTOSAVE_DELAY_MS);
  }

  function scheduleUiSync() {
    const { pageEl } = getElements();
    if (!pageEl) return;

    clearTimeout(uiSyncTimer);
    uiSyncTimer = setTimeout(function () {
      const md = getMarkdown();
      if (window.PairDocsUI && typeof window.PairDocsUI.updateFromEditor === 'function') {
        window.PairDocsUI.updateFromEditor(md, pageEl);
      }
    }, UI_SYNC_DELAY_MS);
  }

  function onDocumentEdited(skipSnapshot) {
    if (!skipSnapshot) {
      // Snapshot recorded lazily on programmatic commands; input records periodically
    }
    updateRibbonActiveState();
    scheduleUiSync();
    scheduleAutoSave();
  }

  /* ========================================================================
     Export .md & Initial Document Load
     ======================================================================== */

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
    const { titleInput } = getElements();
    const mdContent = getMarkdown();
    const filename = `${sanitizeFilename(titleInput ? titleInput.value : '')}.md`;

    const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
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

    if (typeof window.showToast === 'function') {
      window.showToast(`Exported ${filename}`, 'success');
    }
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

    setSaveStatus('Loading…', 'badge-neutral');
    setEditorEnabled(false);

    const { data: doc, error } = await client
      .from('documents')
      .select('id, owner_id, title, content, is_public, doc_locked, updated_at, created_at')
      .eq('id', docId)
      .maybeSingle();

    if (error) {
      const msg = error.message || 'Failed to load document.';
      showWorkspaceError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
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

    const { titleInput, titleReadonly, pageEl } = getElements();
    const docTitle = doc.title || 'Untitled Document';
    const docContent = doc.content || '';

    if (titleInput) titleInput.value = docTitle;
    if (titleReadonly) titleReadonly.textContent = docTitle;
    document.title = `${docTitle} — PairDocs`;

    if (pageEl && window.PairDocsMarkdown) {
      pageEl.innerHTML = window.PairDocsMarkdown.mdToHtml(docContent);
      ensureNonEmptyPage();
      recordHistorySnapshot();
    }

    isDocumentLoaded = true;
    setEditorEnabled(true);
    setSaveStatus('All changes saved', 'badge-success');

    if (window.PairDocsUI && typeof window.PairDocsUI.updateFromEditor === 'function') {
      window.PairDocsUI.updateFromEditor(docContent, pageEl);
    }

    window.pairdocsCurrentDoc = doc;
    window.dispatchEvent(
      new CustomEvent('pairdocs:document-loaded', {
        detail: { doc: doc }
      })
    );
  }

  function runCommand(cmd) {
    switch (cmd) {
      case 'bold':
        toggleInlineTag('strong', ['b']);
        break;
      case 'italic':
        toggleInlineTag('em', ['i']);
        break;
      case 'underline':
        toggleInlineTag('u');
        break;
      case 'strike':
        toggleInlineTag('del', ['s', 'strike']);
        break;
      case 'code':
        toggleInlineTag('code');
        break;
      case 'ul':
      case 'ol':
      case 'task':
        toggleList(cmd);
        break;
      case 'quote':
        convertBlockStyle('quote');
        break;
      case 'link':
        openLinkModal(null);
        break;
      case 'image':
        openPostimagesModal('');
        break;
      case 'table':
        insertTableAtCursor();
        break;
      case 'hr':
        insertDividerAtCursor();
        break;
      case 'undo':
        performUndo();
        break;
      case 'redo':
        performRedo();
        break;
      case 'clear':
        clearFormatting();
        break;
      default:
        break;
    }
  }

  function initEditor() {
    const {
      titleInput,
      titleReadonly,
      pageEl,
      styleSelect,
      ribbonBtns,
      exportBtn,
      postimagesModal,
      postimagesForm,
      closePostimagesBtn,
      cancelPostimagesBtn,
      linkModal,
      linkForm,
      closeLinkBtn,
      cancelLinkBtn,
      altModal,
      altForm,
      closeAltBtn,
      cancelAltBtn
    } = getElements();

    if (pageEl) {
      pageEl.addEventListener('input', function () {
        ensureNonEmptyPage();
        recordHistorySnapshot();
        onDocumentEdited(true);
      });

      pageEl.addEventListener('keydown', handleKeyDown);
      pageEl.addEventListener('paste', handlePaste);
      pageEl.addEventListener('keyup', updateRibbonActiveState);
      pageEl.addEventListener('mouseup', updateRibbonActiveState);

      pageEl.addEventListener('change', function (event) {
        const target = event.target;
        if (target && target.tagName === 'INPUT' && target.type === 'checkbox') {
          const li = target.closest('li.task-item');
          if (li) {
            li.classList.toggle('is-checked', target.checked);
            if (target.checked) target.setAttribute('checked', '');
            else target.removeAttribute('checked');
            recordHistorySnapshot();
            onDocumentEdited(true);
          }
        }
      });

      pageEl.addEventListener('dragover', function (event) {
        if (
          event.dataTransfer &&
          event.dataTransfer.types &&
          Array.from(event.dataTransfer.types).includes('Files')
        ) {
          event.preventDefault();
          if (!isReadOnlyMode) {
            pageEl.classList.add('is-drag-over');
          }
        }
      });

      pageEl.addEventListener('dragleave', function () {
        pageEl.classList.remove('is-drag-over');
      });

      pageEl.addEventListener('drop', function (event) {
        pageEl.classList.remove('is-drag-over');
        const files = event.dataTransfer && event.dataTransfer.files;
        if (!files || files.length === 0) return;

        const imageFile = Array.from(files).find(isImageFile);
        if (imageFile) {
          event.preventDefault();
          if (isReadOnlyMode) return;
          openPostimagesModal((imageFile.name || '').replace(/\.[^.]+$/, ''));
        }
      });
    }

    document.addEventListener('selectionchange', function () {
      if (getEditorSelectionRange()) {
        updateRibbonActiveState();
      }
    });

    if (titleInput) {
      titleInput.addEventListener('input', function () {
        scheduleAutoSave();
      });
    }

    if (styleSelect) {
      styleSelect.addEventListener('change', function () {
        convertBlockStyle(styleSelect.value);
      });
    }

    ribbonBtns.forEach(function (btn) {
      btn.addEventListener('mousedown', function (event) {
        // Keep editor caret selection intact before clicking toolbar buttons
        event.preventDefault();
      });
      btn.addEventListener('click', function () {
        runCommand(btn.getAttribute('data-cmd'));
      });
    });

    if (exportBtn) {
      exportBtn.addEventListener('click', handleExportMarkdown);
    }

    if (postimagesForm) postimagesForm.addEventListener('submit', handlePostimagesSubmit);
    if (closePostimagesBtn) closePostimagesBtn.addEventListener('click', closePostimagesModal);
    if (cancelPostimagesBtn) cancelPostimagesBtn.addEventListener('click', closePostimagesModal);

    if (linkForm) linkForm.addEventListener('submit', handleLinkSubmit);
    if (closeLinkBtn) closeLinkBtn.addEventListener('click', closeLinkModal);
    if (cancelLinkBtn) cancelLinkBtn.addEventListener('click', closeLinkModal);

    if (altForm) altForm.addEventListener('submit', handleAltSubmit);
    if (closeAltBtn) closeAltBtn.addEventListener('click', closeAltModal);
    if (cancelAltBtn) cancelAltBtn.addEventListener('click', closeAltModal);

    [postimagesModal, linkModal, altModal].forEach(function (modalEl) {
      if (!modalEl) return;
      modalEl.addEventListener('click', function (event) {
        if (event.target === modalEl) {
          if (modalEl === postimagesModal) closePostimagesModal();
          else if (modalEl === linkModal) closeLinkModal();
          else if (modalEl === altModal) closeAltModal();
        }
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (postimagesModal && postimagesModal.classList.contains('is-open')) closePostimagesModal();
      if (linkModal && linkModal.classList.contains('is-open')) closeLinkModal();
      if (altModal && altModal.classList.contains('is-open')) closeAltModal();
    });

    window.PairDocsEditor = {
      getMarkdown: getMarkdown,
      runCommand: runCommand,
      convertBlockStyle: convertBlockStyle,
      toggleList: toggleList,
      openLinkModal: openLinkModal,
      openAltModal: openAltModal,
      recordSnapshot: recordHistorySnapshot,
      notifyEdited: function () {
        onDocumentEdited(true);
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
          pageEl &&
          window.PairDocsMarkdown &&
          updatedDoc.content !== getMarkdown()
        ) {
          saveCurrentSelection();
          pageEl.innerHTML = window.PairDocsMarkdown.mdToHtml(updatedDoc.content);
          ensureNonEmptyPage();
          if (!isReadOnlyMode) restoreSavedSelection();
          if (window.PairDocsUI && typeof window.PairDocsUI.updateFromEditor === 'function') {
            window.PairDocsUI.updateFromEditor(updatedDoc.content, pageEl);
          }
        }
      }
    };

    loadDocument();
  }

  document.addEventListener('DOMContentLoaded', initEditor);
})();
