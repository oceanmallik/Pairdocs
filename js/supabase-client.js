/**
 * PairDocs — Supabase Client Initialization & Shared Toast Utility
 *
 * Replace SUPABASE_URL and SUPABASE_KEY with your Supabase project's
 * URL and Publishable (anon) Key from Project Settings -> API.
 */
const SUPABASE_URL = 'https://ifrmfqfsluqfqnfjijzf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_XOubLuwJF4RY71NVxy-R_A_SSdsJRse';

if (window.supabase && typeof window.supabase.createClient === 'function') {
  window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} else {
  console.error(
    'PairDocs: Supabase JS SDK not found. Ensure @supabase/supabase-js@2 is loaded before js/supabase-client.js.'
  );
}

(function () {
  const MAX_TOASTS = 4;
  const TOAST_DURATION_MS = 3200;

  function getOrCreateToastContainer() {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'true');
      document.body.appendChild(container);
    }
    return container;
  }

  /**
   * Display a lightweight, self-dismissing toast notification.
   * @param {string} message
   * @param {'info'|'success'|'error'|'warning'|boolean} [variant='info']
   */
  function showToast(message, variant) {
    if (!message || !document.body) return;

    const container = getOrCreateToastContainer();
    while (container.children.length >= MAX_TOASTS) {
      container.firstElementChild.remove();
    }

    let type = 'info';
    if (variant === true || variant === 'error') {
      type = 'error';
    } else if (variant === 'success' || variant === 'warning') {
      type = variant;
    }

    const toast = document.createElement('div');
    toast.className = 'toast' + (type !== 'info' ? ' is-' + type : '');
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(function () {
      toast.classList.add('is-visible');
    });

    setTimeout(function () {
      toast.classList.remove('is-visible');
      setTimeout(function () {
        toast.remove();
      }, 220);
    }, TOAST_DURATION_MS);
  }

  window.showToast = showToast;
  window.PairDocsToast = { show: showToast };
})();
