/**
 * PairDocs: Theme Toggle, Side Panel Tabs (Chat | Markdown | Outline) & Status Bar
 */
(function () {
  'use strict';

  const THEME_STORAGE_KEY = 'pairdocs-theme';

  function getElements() {
    return {
      themeToggleBtn: document.getElementById('theme-toggle-btn'),
      sidePanel: document.getElementById('side-panel'),
      panelBackdrop: document.getElementById('panel-backdrop'),
      togglePanelBtn: document.getElementById('toggle-panel-btn'),
      closePanelBtn: document.getElementById('close-panel-btn'),
      tabList: document.querySelector('.panel-tabs'),
      tabBtns: document.querySelectorAll('.panel-tab-btn'),
      panelViews: document.querySelectorAll('.panel-view'),
      markdownSourceView: document.getElementById('markdown-source-view'),
      markdownSourceModeBadge: document.getElementById('markdown-source-mode-badge'),
      copyMarkdownBtn: document.getElementById('copy-markdown-btn'),
      outlineList: document.getElementById('outline-list'),
      statusWords: document.getElementById('status-words'),
      statusChars: document.getElementById('status-chars'),
      statusReadingTime: document.getElementById('status-reading-time')
    };
  }

  /* ========================================================================
     Light / Dark Theme Toggle (prefers-color-scheme default + manual override)
     ======================================================================== */

  function getEffectiveTheme() {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  function updateThemeButtonLabel() {
    const { themeToggleBtn } = getElements();
    if (!themeToggleBtn) return;
    const current = getEffectiveTheme();
    const labelSpan = document.getElementById('theme-toggle-label');
    if (labelSpan) {
      labelSpan.textContent = current === 'dark' ? 'Light Theme' : 'Dark Theme';
    } else {
      themeToggleBtn.textContent = current === 'dark' ? '☀ Light' : '☾ Dark';
    }
    themeToggleBtn.setAttribute(
      'aria-label',
      current === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
    );
  }

  function toggleTheme() {
    const current = getEffectiveTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch (_e) {}
    updateThemeButtonLabel();
  }

  /* ========================================================================
     Side Panel Open / Close / Tab Switching
     ======================================================================== */

  function openPanel(tabName) {
    const { sidePanel, panelBackdrop, togglePanelBtn } = getElements();
    if (!sidePanel || document.body.classList.contains('is-public-readonly')) return;

    sidePanel.classList.add('is-open');
    if (panelBackdrop && window.innerWidth <= 820) {
      panelBackdrop.classList.add('is-open');
    }
    if (togglePanelBtn) {
      togglePanelBtn.setAttribute('aria-expanded', 'true');
    }
    if (tabName) {
      switchTab(tabName);
    }
  }

  function closePanel() {
    const { sidePanel, panelBackdrop, togglePanelBtn } = getElements();
    if (sidePanel) sidePanel.classList.remove('is-open');
    if (panelBackdrop) panelBackdrop.classList.remove('is-open');
    if (togglePanelBtn) {
      togglePanelBtn.setAttribute('aria-expanded', 'false');
    }
  }

  function togglePanel() {
    const { sidePanel } = getElements();
    if (!sidePanel) return;
    if (sidePanel.classList.contains('is-open')) {
      closePanel();
    } else {
      openPanel();
    }
  }

  function switchTab(tabName) {
    const { tabBtns, panelViews } = getElements();
    const targetBtn = document.getElementById(`tab-btn-${tabName}`);
    if (targetBtn && targetBtn.classList.contains('hidden')) {
      tabName = 'markdown';
    }

    tabBtns.forEach(function (btn) {
      const active = btn.getAttribute('data-panel-tab') === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    panelViews.forEach(function (view) {
      const active = view.id === `panel-${tabName}`;
      view.classList.toggle('is-active', active);
    });

    if (
      tabName === 'chat' &&
      window.PairDocsChat &&
      typeof window.PairDocsChat.scrollToBottom === 'function'
    ) {
      window.PairDocsChat.scrollToBottom();
    }
  }

  /* ========================================================================
     Live Markdown Source, Outline & Status Bar Metrics
     ======================================================================== */

  function updateStatusBar(plainText) {
    const { statusWords, statusChars, statusReadingTime } = getElements();
    const normalized = (plainText || '').replace(/\u200B/g, '').trim();
    const words = normalized ? normalized.split(/\s+/).length : 0;
    const chars = (plainText || '').replace(/\u200B/g, '').length;
    const minutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 200));

    if (statusWords) {
      statusWords.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    }
    if (statusChars) {
      statusChars.textContent = `${chars} ${chars === 1 ? 'char' : 'chars'}`;
    }
    if (statusReadingTime) {
      statusReadingTime.textContent = `${minutes} min read`;
    }
  }

  function updateOutline(pageEl) {
    const { outlineList } = getElements();
    if (!outlineList || !pageEl) return;

    outlineList.innerHTML = '';
    const headings = Array.from(pageEl.querySelectorAll('h1, h2, h3'));

    if (headings.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'text-xs text-muted';
      emptyLi.style.padding = '0.75rem';
      emptyLi.textContent = 'Add headings (H1 to H3) to build an outline.';
      outlineList.appendChild(emptyLi);
      return;
    }

    headings.forEach(function (heading, idx) {
      const level = heading.tagName[1];
      const text = (heading.textContent || '').trim() || `Untitled Heading ${idx + 1}`;

      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outline-item-btn';
      btn.setAttribute('data-level', level);
      btn.textContent = text;
      btn.title = text;

      btn.addEventListener('click', function () {
        heading.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (pageEl.getAttribute('contenteditable') === 'true') {
          pageEl.focus();
          const sel = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(heading);
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
        }
        if (window.innerWidth <= 820) {
          closePanel();
        }
      });

      li.appendChild(btn);
      outlineList.appendChild(li);
    });
  }

  function setSourceEditable(editable) {
    const { markdownSourceView, markdownSourceModeBadge } = getElements();
    const canEdit = Boolean(editable);
    if (markdownSourceView) {
      if ('readOnly' in markdownSourceView) {
        markdownSourceView.readOnly = !canEdit;
      }
      markdownSourceView.setAttribute('aria-readonly', canEdit ? 'false' : 'true');
    }
    if (markdownSourceModeBadge) {
      markdownSourceModeBadge.textContent = canEdit ? 'Editable' : 'Read-only';
    }
  }

  function updateFromEditor(markdownText, pageEl, options) {
    const { markdownSourceView } = getElements();
    const skipSourceSync = Boolean(options && options.skipSourceSync);
    if (
      markdownSourceView &&
      !skipSourceSync &&
      document.activeElement !== markdownSourceView
    ) {
      const nextValue = markdownText || '';
      if ('value' in markdownSourceView) {
        if (markdownSourceView.value !== nextValue) {
          markdownSourceView.value = nextValue;
        }
      } else {
        markdownSourceView.textContent = nextValue;
      }
    }
    if (pageEl) {
      updateOutline(pageEl);
      updateStatusBar(pageEl.innerText || pageEl.textContent || '');
    }
  }

  async function handleCopyMarkdownSource() {
    const { markdownSourceView } = getElements();
    const fallbackText =
      markdownSourceView &&
      ('value' in markdownSourceView ? markdownSourceView.value : markdownSourceView.textContent);
    const md =
      (window.PairDocsEditor && typeof window.PairDocsEditor.getMarkdown === 'function'
        ? window.PairDocsEditor.getMarkdown()
        : fallbackText) || '';

    try {
      await navigator.clipboard.writeText(md);
      if (typeof window.showToast === 'function') {
        window.showToast('Markdown copied to clipboard', 'success');
      }
    } catch (_err) {
      if (typeof window.showToast === 'function') {
        window.showToast('Unable to copy Markdown.', 'error');
      }
    }
  }

  function initUI() {
    updateThemeButtonLabel();

    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
        if (!document.documentElement.getAttribute('data-theme')) {
          updateThemeButtonLabel();
        }
      });
    }

    const {
      themeToggleBtn,
      togglePanelBtn,
      closePanelBtn,
      panelBackdrop,
      tabList,
      tabBtns,
      markdownSourceView,
      copyMarkdownBtn
    } = getElements();

    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', toggleTheme);
    }

    if (togglePanelBtn) {
      togglePanelBtn.addEventListener('click', togglePanel);
    }

    if (closePanelBtn) {
      closePanelBtn.addEventListener('click', closePanel);
    }

    if (panelBackdrop) {
      panelBackdrop.addEventListener('click', closePanel);
    }

    tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-panel-tab'));
      });
    });

    if (tabList) {
      tabList.addEventListener('keydown', function (event) {
        const visibleTabs = Array.from(tabBtns).filter(function (b) {
          return !b.classList.contains('hidden');
        });
        const idx = visibleTabs.indexOf(document.activeElement);
        if (idx === -1) return;

        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          const dir = event.key === 'ArrowRight' ? 1 : -1;
          const next = visibleTabs[(idx + dir + visibleTabs.length) % visibleTabs.length];
          if (next) {
            next.focus();
            switchTab(next.getAttribute('data-panel-tab'));
          }
        }
      });
    }

    if (copyMarkdownBtn) {
      copyMarkdownBtn.addEventListener('click', handleCopyMarkdownSource);
    }

    if (markdownSourceView && 'value' in markdownSourceView) {
      markdownSourceView.addEventListener('input', function () {
        if (markdownSourceView.readOnly) return;
        if (
          window.PairDocsEditor &&
          typeof window.PairDocsEditor.applyRawMarkdown === 'function'
        ) {
          window.PairDocsEditor.applyRawMarkdown(markdownSourceView.value);
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && window.innerWidth <= 820) {
        const { sidePanel } = getElements();
        if (sidePanel && sidePanel.classList.contains('is-open')) {
          closePanel();
        }
      }
    });

    window.PairDocsUI = {
      openPanel: openPanel,
      closePanel: closePanel,
      switchTab: switchTab,
      updateFromEditor: updateFromEditor,
      setSourceEditable: setSourceEditable,
      toggleTheme: toggleTheme
    };
  }

  document.addEventListener('DOMContentLoaded', initUI);
})();
