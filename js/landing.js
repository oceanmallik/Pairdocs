/**
 * PairDocs: Interactive Landing Page Showcase & Bento Previews
 */
(function () {
  'use strict';

  function initShowcaseTabs() {
    const tabList = document.querySelector('.showcase-tabs');
    const tabBtns = Array.from(document.querySelectorAll('.showcase-tab-btn'));
    const panels = Array.from(document.querySelectorAll('.showcase-panel'));
    if (tabBtns.length === 0 || panels.length === 0) return;

    function activateTab(tabId) {
      tabBtns.forEach(function (btn) {
        const active = btn.getAttribute('data-showcase-tab') === tabId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      panels.forEach(function (panel) {
        const active = panel.id === `showcase-panel-${tabId}`;
        panel.classList.toggle('is-active', active);
      });
    }

    tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activateTab(btn.getAttribute('data-showcase-tab'));
      });
    });

    if (tabList) {
      tabList.addEventListener('keydown', function (event) {
        const idx = tabBtns.indexOf(document.activeElement);
        if (idx === -1) return;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          const dir = event.key === 'ArrowRight' ? 1 : -1;
          const next = tabBtns[(idx + dir + tabBtns.length) % tabBtns.length];
          if (next) {
            next.focus();
            activateTab(next.getAttribute('data-showcase-tab'));
          }
        }
      });
    }
  }

  function initDemoToggles() {
    const showcasePill = document.getElementById('showcase-public-toggle');
    const showcaseLabel = document.getElementById('showcase-public-label');
    if (showcasePill && showcaseLabel) {
      showcasePill.addEventListener('click', function () {
        const isPublic = showcasePill.getAttribute('data-state') !== 'private';
        const nextState = isPublic ? 'private' : 'public';
        showcasePill.setAttribute('data-state', nextState);
        showcaseLabel.textContent = nextState === 'public' ? 'Public' : 'Private';
        showcasePill.classList.toggle('badge-accent', nextState === 'public');
        showcasePill.classList.toggle('badge-neutral', nextState !== 'public');
      });
    }

    const bentoSwitch = document.getElementById('bento-readonly-toggle');
    const bentoStateLabel = document.getElementById('bento-readonly-state');
    if (bentoSwitch && bentoStateLabel) {
      bentoSwitch.addEventListener('change', function () {
        bentoStateLabel.textContent = bentoSwitch.checked
          ? 'Clean Public Article'
          : 'Split Editor';
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initShowcaseTabs();
    initDemoToggles();
  });
})();
