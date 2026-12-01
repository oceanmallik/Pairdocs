/**
 * PairDocs: Custom Right-Click & Long-Press Context Menu (Range/Selection APIs, ARIA & Keyboard Accessible)
 */
(function () {
  'use strict';

  const LONG_PRESS_MS = 500;
  let menuEl = null;
  let pageEl = null;
  let savedRange = null;
  let ctxTarget = {
    anchor: null,
    image: null,
    pageBreak: null,
    cell: null,
    row: null,
    table: null
  };
  let longPressTimer = null;
  let touchStartPos = { x: 0, y: 0 };

  function notify(msg, variant) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg, variant);
    }
  }

  function restoreRange() {
    if (!pageEl) return null;
    const sel = window.getSelection();
    if (savedRange && pageEl.contains(savedRange.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
      return savedRange;
    }
    return null;
  }

  function closeMenu(returnFocus) {
    if (!menuEl) return;
    menuEl.classList.remove('is-open');
    menuEl.innerHTML = '';
    if (returnFocus && pageEl) {
      pageEl.focus();
    }
  }

  /* ========================================================================
     Clipboard & Table / Image / Link Operations (Pure DOM / Range APIs)
     ======================================================================== */

  async function copySelectionToClipboard() {
    const range = restoreRange();
    const text = range ? range.toString() : '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (_err) {
      notify('Clipboard copy requires browser permission.', 'warning');
    }
  }

  async function cutSelectionToClipboard() {
    const range = restoreRange();
    const text = range ? range.toString() : '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
      range.deleteContents();
      if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
    } catch (_err) {
      notify('Clipboard cut requires browser permission.', 'warning');
    }
  }

  async function pastePlainTextFromClipboard() {
    const range = restoreRange();
    if (!range) return;
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);

      const sel = window.getSelection();
      const after = document.createRange();
      after.setStartAfter(node);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);

      if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
    } catch (_err) {
      notify('Use Ctrl+V / Cmd+V to paste directly.', 'info');
    }
  }

  function selectAllInPage() {
    if (!pageEl) return;
    pageEl.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(pageEl);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function removeLinkElement(anchor) {
    if (!anchor || !anchor.parentNode) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    const textNode = document.createTextNode(anchor.textContent || '');
    anchor.parentNode.replaceChild(textNode, anchor);
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function setImageSize(img, size) {
    if (!img) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    img.classList.remove('img-size-small', 'img-size-medium', 'img-size-full');
    img.classList.add(`img-size-${size}`);
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function setImageAlign(img, align) {
    if (!img) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    img.classList.remove('img-align-left', 'img-align-center', 'img-align-right');
    img.classList.add(`img-align-${align}`);
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function deleteImageElement(img) {
    if (!img || !img.parentNode) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    const parent = img.parentElement;
    img.remove();
    if (parent && parent !== pageEl && !parent.textContent.trim() && !parent.querySelector('img')) {
      parent.remove();
    }
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function insertTableRow(cell, row, offset) {
    if (!row || !row.parentElement) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();

    const colCount = row.children.length || 1;
    const isInHead = row.parentElement.tagName.toLowerCase() === 'thead';
    const table = row.closest('table');
    let targetParent = row.parentElement;
    let refNode = offset < 0 ? row : row.nextSibling;

    // Adding a row below thead places it at the top of tbody
    if (isInHead && offset > 0 && table) {
      let tbody = table.querySelector('tbody');
      if (!tbody) {
        tbody = document.createElement('tbody');
        table.appendChild(tbody);
      }
      targetParent = tbody;
      refNode = tbody.firstChild;
    }

    const newTr = document.createElement('tr');
    const cellTag = isInHead && offset < 0 ? 'th' : 'td';
    for (let i = 0; i < colCount; i++) {
      const c = document.createElement(cellTag);
      c.innerHTML = '<br>';
      newTr.appendChild(c);
    }

    targetParent.insertBefore(newTr, refNode);
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function insertTableColumn(cell, table, offset) {
    if (!cell || !table) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();

    const colIndex = Array.from(cell.parentElement.children).indexOf(cell);
    const rows = table.querySelectorAll('tr');
    rows.forEach(function (tr) {
      const isHeader = tr.parentElement && tr.parentElement.tagName.toLowerCase() === 'thead';
      const newCell = document.createElement(isHeader ? 'th' : 'td');
      newCell.innerHTML = isHeader ? 'Column' : '<br>';
      const refCell = tr.children[offset > 0 ? colIndex + 1 : colIndex] || null;
      tr.insertBefore(newCell, refCell);
    });
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function deleteTableRow(row, table) {
    if (!row || !table) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    const totalRows = table.querySelectorAll('tr').length;
    if (totalRows <= 1) {
      table.remove();
    } else {
      row.remove();
    }
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function deleteTableColumn(cell, table) {
    if (!cell || !table) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    const colIndex = Array.from(cell.parentElement.children).indexOf(cell);
    const colCount = cell.parentElement.children.length;
    if (colCount <= 1) {
      table.remove();
    } else {
      table.querySelectorAll('tr').forEach(function (tr) {
        if (tr.children[colIndex]) tr.children[colIndex].remove();
      });
    }
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  function deleteTable(table) {
    if (!table) return;
    if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
    table.remove();
    if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
  }

  /* ========================================================================
     Menu DOM Builder & Positioning
     ======================================================================== */

  function makeDivider() {
    const div = document.createElement('div');
    div.className = 'ctx-divider';
    div.setAttribute('role', 'separator');
    return div;
  }

  function makeItem(label, shortcut, onClick, isDanger) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isDanger ? 'ctx-item is-danger' : 'ctx-item';
    btn.setAttribute('role', 'menuitem');
    btn.tabIndex = -1;

    const textSpan = document.createElement('span');
    textSpan.textContent = label;
    btn.appendChild(textSpan);

    if (shortcut) {
      const scSpan = document.createElement('span');
      scSpan.className = 'ctx-shortcut';
      scSpan.textContent = shortcut;
      btn.appendChild(scSpan);
    }

    btn.addEventListener('click', function (event) {
      event.stopPropagation();
      closeMenu(false);
      onClick();
    });

    return btn;
  }

  function makeSubmenu(label, subItems) {
    const wrap = document.createElement('div');
    wrap.className = 'ctx-submenu-wrap';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ctx-item';
    trigger.setAttribute('role', 'menuitem');
    trigger.setAttribute('aria-haspopup', 'true');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.tabIndex = -1;

    const textSpan = document.createElement('span');
    textSpan.textContent = label;
    const arrowSpan = document.createElement('span');
    arrowSpan.className = 'ctx-shortcut';
    arrowSpan.textContent = '▸';
    trigger.appendChild(textSpan);
    trigger.appendChild(arrowSpan);

    const sub = document.createElement('div');
    sub.className = 'ctx-submenu';
    sub.setAttribute('role', 'menu');

    subItems.forEach(function (cfg) {
      sub.appendChild(makeItem(cfg.label, cfg.shortcut, cfg.action, cfg.danger));
    });

    function openSub() {
      menuEl.querySelectorAll('.ctx-submenu-wrap.is-submenu-open').forEach(function (el) {
        if (el !== wrap) {
          el.classList.remove('is-submenu-open');
          const t = el.querySelector('[aria-haspopup="true"]');
          if (t) t.setAttribute('aria-expanded', 'false');
        }
      });
      wrap.classList.add('is-submenu-open');
      trigger.setAttribute('aria-expanded', 'true');
      const rect = wrap.getBoundingClientRect();
      sub.classList.toggle('open-left', rect.right + 190 > window.innerWidth);
    }

    wrap.addEventListener('mouseenter', openSub);
    wrap.addEventListener('mouseleave', function () {
      wrap.classList.remove('is-submenu-open');
      trigger.setAttribute('aria-expanded', 'false');
    });
    trigger.addEventListener('click', function (event) {
      event.stopPropagation();
      if (wrap.classList.contains('is-submenu-open')) {
        wrap.classList.remove('is-submenu-open');
        trigger.setAttribute('aria-expanded', 'false');
      } else {
        openSub();
      }
    });

    wrap.appendChild(trigger);
    wrap.appendChild(sub);
    return wrap;
  }

  function buildContextMenuItems() {
    menuEl.innerHTML = '';

    // Contextual: Link
    if (ctxTarget.anchor) {
      const a = ctxTarget.anchor;
      const href = a.getAttribute('href') || '';
      menuEl.appendChild(
        makeItem('Open link', '', function () {
          if (href) window.open(href, '_blank', 'noopener,noreferrer');
        })
      );
      menuEl.appendChild(
        makeItem('Edit link', '', function () {
          if (window.PairDocsEditor) window.PairDocsEditor.openLinkModal(a);
        })
      );
      menuEl.appendChild(
        makeItem('Copy link', '', async function () {
          try {
            await navigator.clipboard.writeText(href);
            notify('Link copied to clipboard', 'success');
          } catch (_e) {
            notify('Unable to copy link.', 'error');
          }
        })
      );
      menuEl.appendChild(
        makeItem('Remove link', '', function () {
          removeLinkElement(a);
        }, true)
      );
      menuEl.appendChild(makeDivider());
    }

    // Contextual: Image
    if (ctxTarget.image) {
      const img = ctxTarget.image;
      menuEl.appendChild(
        makeSubmenu('Resize image', [
          { label: 'Small (35%)', action: function () { setImageSize(img, 'small'); } },
          { label: 'Medium (65%)', action: function () { setImageSize(img, 'medium'); } },
          { label: 'Full width (100%)', action: function () { setImageSize(img, 'full'); } }
        ])
      );
      menuEl.appendChild(
        makeSubmenu('Align image', [
          { label: 'Align Left', action: function () { setImageAlign(img, 'left'); } },
          { label: 'Align Center', action: function () { setImageAlign(img, 'center'); } },
          { label: 'Align Right', action: function () { setImageAlign(img, 'right'); } }
        ])
      );
      menuEl.appendChild(
        makeItem('Edit alt text', '', function () {
          if (window.PairDocsEditor) window.PairDocsEditor.openAltModal(img);
        })
      );
      menuEl.appendChild(
        makeItem('Delete image', '', function () {
          deleteImageElement(img);
        }, true)
      );
      menuEl.appendChild(makeDivider());
    }

    // Contextual: Page Break
    if (ctxTarget.pageBreak) {
      const pb = ctxTarget.pageBreak;
      menuEl.appendChild(
        makeItem('Delete page break', '', function () {
          if (window.PairDocsEditor) window.PairDocsEditor.recordSnapshot();
          pb.remove();
          if (window.PairDocsEditor) window.PairDocsEditor.notifyEdited();
        }, true)
      );
      menuEl.appendChild(makeDivider());
    }

    // Contextual: Table
    if (ctxTarget.cell && ctxTarget.table) {
      const cell = ctxTarget.cell;
      const row = ctxTarget.row;
      const table = ctxTarget.table;
      menuEl.appendChild(
        makeSubmenu('Table actions', [
          { label: 'Insert row above', action: function () { insertTableRow(cell, row, -1); } },
          { label: 'Insert row below', action: function () { insertTableRow(cell, row, 1); } },
          { label: 'Insert column left', action: function () { insertTableColumn(cell, table, -1); } },
          { label: 'Insert column right', action: function () { insertTableColumn(cell, table, 1); } },
          { label: 'Delete row', action: function () { deleteTableRow(row, table); }, danger: true },
          { label: 'Delete column', action: function () { deleteTableColumn(cell, table); }, danger: true },
          { label: 'Delete table', action: function () { deleteTable(table); }, danger: true }
        ])
      );
      menuEl.appendChild(makeDivider());
    }

    // Always: Clipboard & Selection
    menuEl.appendChild(makeItem('Cut', 'Ctrl+X', cutSelectionToClipboard));
    menuEl.appendChild(makeItem('Copy', 'Ctrl+C', copySelectionToClipboard));
    menuEl.appendChild(makeItem('Paste', 'Ctrl+V', pastePlainTextFromClipboard));
    menuEl.appendChild(makeItem('Paste as plain text', '', pastePlainTextFromClipboard));
    menuEl.appendChild(makeItem('Select all', 'Ctrl+A', selectAllInPage));
    menuEl.appendChild(makeDivider());

    // Always: Formatting
    menuEl.appendChild(
      makeItem('Bold', 'Ctrl+B', function () {
        restoreRange();
        if (window.PairDocsEditor) window.PairDocsEditor.runCommand('bold');
      })
    );
    menuEl.appendChild(
      makeItem('Italic', 'Ctrl+I', function () {
        restoreRange();
        if (window.PairDocsEditor) window.PairDocsEditor.runCommand('italic');
      })
    );
    menuEl.appendChild(
      makeItem('Underline', 'Ctrl+U', function () {
        restoreRange();
        if (window.PairDocsEditor) window.PairDocsEditor.runCommand('underline');
      })
    );
    menuEl.appendChild(
      makeSubmenu('Heading', [
        {
          label: 'Normal text',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.convertBlockStyle('normal');
          }
        },
        {
          label: 'Heading 1',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.convertBlockStyle('h1');
          }
        },
        {
          label: 'Heading 2',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.convertBlockStyle('h2');
          }
        },
        {
          label: 'Heading 3',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.convertBlockStyle('h3');
          }
        }
      ])
    );
    menuEl.appendChild(
      makeSubmenu('List', [
        {
          label: 'Bullet list',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.toggleList('ul');
          }
        },
        {
          label: 'Numbered list',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.toggleList('ol');
          }
        },
        {
          label: 'Task list',
          action: function () {
            restoreRange();
            if (window.PairDocsEditor) window.PairDocsEditor.toggleList('task');
          }
        }
      ])
    );
    menuEl.appendChild(
      makeItem('Clear formatting', 'Ctrl+\\', function () {
        restoreRange();
        if (window.PairDocsEditor) window.PairDocsEditor.runCommand('clear');
      })
    );
  }

  function openMenuAt(clientX, clientY, targetEl) {
    if (!menuEl || !pageEl) return;

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && pageEl.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      savedRange = sel.getRangeAt(0).cloneRange();
    }

    const anchor = targetEl.closest('a');
    const image = targetEl.closest('img');
    const pageBreak = targetEl.closest('.preview-page-break');
    const cell = targetEl.closest('td, th');
    const row = cell ? cell.closest('tr') : null;
    const table = cell ? cell.closest('table') : null;

    ctxTarget = {
      anchor: anchor && pageEl.contains(anchor) ? anchor : null,
      image: image && pageEl.contains(image) ? image : null,
      pageBreak: pageBreak && pageEl.contains(pageBreak) ? pageBreak : null,
      cell: cell && pageEl.contains(cell) ? cell : null,
      row: row && pageEl.contains(row) ? row : null,
      table: table && pageEl.contains(table) ? table : null
    };

    buildContextMenuItems();
    menuEl.classList.add('is-open');

    // Clamp inside viewport bounds
    const rect = menuEl.getBoundingClientRect();
    const pad = 8;
    const x = Math.min(Math.max(clientX, pad), Math.max(pad, window.innerWidth - rect.width - pad));
    const y = Math.min(Math.max(clientY, pad), Math.max(pad, window.innerHeight - rect.height - pad));

    menuEl.style.left = `${x}px`;
    menuEl.style.top = `${y}px`;

    const firstItem = menuEl.querySelector(':scope > .ctx-item, :scope > .ctx-submenu-wrap > .ctx-item');
    if (firstItem) firstItem.focus();
  }

  function handleMenuKeyDown(event) {
    if (!menuEl || !menuEl.classList.contains('is-open')) return;

    const activeSub = menuEl.querySelector('.ctx-submenu-wrap.is-submenu-open > .ctx-submenu');
    const container = activeSub || menuEl;
    const items = Array.from(
      container.querySelectorAll(':scope > .ctx-item, :scope > .ctx-submenu-wrap > .ctx-item')
    );
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement);

    if (event.key === 'Escape') {
      event.preventDefault();
      if (activeSub) {
        const wrap = activeSub.parentElement;
        wrap.classList.remove('is-submenu-open');
        const trigger = wrap.querySelector('[aria-haspopup="true"]');
        if (trigger) {
          trigger.setAttribute('aria-expanded', 'false');
          trigger.focus();
        }
      } else {
        closeMenu(true);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = items[(currentIndex + 1 + items.length) % items.length];
      if (next) next.focus();
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = items[(currentIndex - 1 + items.length) % items.length];
      if (prev) prev.focus();
      return;
    }

    if (event.key === 'ArrowRight') {
      const wrap = document.activeElement && document.activeElement.closest('.ctx-submenu-wrap');
      if (wrap && !wrap.classList.contains('is-submenu-open')) {
        event.preventDefault();
        wrap.classList.add('is-submenu-open');
        document.activeElement.setAttribute('aria-expanded', 'true');
        const firstSub = wrap.querySelector('.ctx-submenu .ctx-item');
        if (firstSub) firstSub.focus();
      }
      return;
    }

    if (event.key === 'ArrowLeft' && activeSub) {
      event.preventDefault();
      const wrap = activeSub.parentElement;
      wrap.classList.remove('is-submenu-open');
      const trigger = wrap.querySelector('[aria-haspopup="true"]');
      if (trigger) {
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus();
      }
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      if (document.activeElement && document.activeElement.classList.contains('ctx-item')) {
        event.preventDefault();
        document.activeElement.click();
      }
    }
  }

  function initContextMenu() {
    menuEl = document.getElementById('context-menu');
    pageEl = document.getElementById('editor-page');
    if (!menuEl || !pageEl) return;

    pageEl.addEventListener('contextmenu', function (event) {
      if (document.body.classList.contains('is-public-readonly')) return;
      if (pageEl.getAttribute('contenteditable') !== 'true') return;
      // Hold Shift+Right-Click to pass through to browser native spellcheck menu
      if (event.shiftKey) return;

      event.preventDefault();
      openMenuAt(event.clientX, event.clientY, event.target);
    });

    // Touch long-press support
    pageEl.addEventListener(
      'touchstart',
      function (event) {
        if (document.body.classList.contains('is-public-readonly')) return;
        if (event.touches.length !== 1) return;
        const touch = event.touches[0];
        touchStartPos = { x: touch.clientX, y: touch.clientY };
        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(function () {
          openMenuAt(touch.clientX, touch.clientY, event.target);
        }, LONG_PRESS_MS);
      },
      { passive: true }
    );

    pageEl.addEventListener(
      'touchmove',
      function (event) {
        if (!longPressTimer || event.touches.length !== 1) return;
        const touch = event.touches[0];
        if (
          Math.abs(touch.clientX - touchStartPos.x) > 10 ||
          Math.abs(touch.clientY - touchStartPos.y) > 10
        ) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      },
      { passive: true }
    );

    pageEl.addEventListener('touchend', function () {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    });

    pageEl.addEventListener('touchcancel', function () {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    });

    menuEl.addEventListener('keydown', handleMenuKeyDown);

    document.addEventListener('mousedown', function (event) {
      if (menuEl.classList.contains('is-open') && !menuEl.contains(event.target)) {
        closeMenu(false);
      }
    });

    window.addEventListener('resize', function () {
      closeMenu(false);
    });

    window.addEventListener('blur', function () {
      closeMenu(false);
    });

    const canvas = document.querySelector('.workspace-canvas');
    if (canvas) {
      canvas.addEventListener(
        'scroll',
        function () {
          closeMenu(false);
        },
        { passive: true }
      );
    }
  }

  document.addEventListener('DOMContentLoaded', initContextMenu);
})();
