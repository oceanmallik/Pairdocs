/**
 * PairDocs: Authentication & First-Time @username Onboarding
 */
(function () {
  const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
  const FALLBACK_AVATAR =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.3 3.6-6 8-6s8 2.7 8 6"/></svg>'
    );

  let currentSession = null;
  let authCheckSeq = 0;
  let availabilityTimer = null;
  let verifiedUsername = null;

  function getElements() {
    return {
      heroSection: document.getElementById('hero-section'),
      authSection: document.getElementById('authenticated-section'),
      googleSigninBtn: document.getElementById('google-signin-btn'),
      authError: document.getElementById('auth-error'),
      navUserMenu: document.getElementById('nav-user-menu'),
      navUserAvatar: document.getElementById('nav-user-avatar'),
      navUserUsername: document.getElementById('nav-user-username'),
      signoutBtn: document.getElementById('signout-btn'),
      dashboardUsername: document.getElementById('dashboard-username'),
      dashboardFullname: document.getElementById('dashboard-fullname'),
      onboardingModal: document.getElementById('onboarding-modal'),
      onboardingForm: document.getElementById('onboarding-form'),
      usernameInput: document.getElementById('onboarding-username-input'),
      usernameFeedback: document.getElementById('username-feedback'),
      onboardingSubmitBtn: document.getElementById('onboarding-submit-btn')
    };
  }

  function showAuthError(message) {
    const { authError } = getElements();
    if (!authError) return;
    if (message) {
      authError.textContent = message;
      authError.classList.remove('hidden');
    } else {
      authError.textContent = '';
      authError.classList.add('hidden');
    }
  }

  function setFeedback(message, state) {
    const { usernameFeedback } = getElements();
    if (!usernameFeedback) return;
    usernameFeedback.textContent = message;
    usernameFeedback.classList.remove('is-valid', 'is-invalid', 'is-checking');
    if (state) {
      usernameFeedback.classList.add(state);
    }
  }

  function setLoggedOutUI() {
    const {
      heroSection,
      authSection,
      navUserMenu,
      onboardingModal,
      googleSigninBtn
    } = getElements();

    if (heroSection) heroSection.classList.remove('hidden');
    if (authSection) authSection.classList.add('hidden');
    if (navUserMenu) navUserMenu.classList.add('hidden');
    if (onboardingModal) onboardingModal.classList.remove('is-open');
    if (googleSigninBtn) googleSigninBtn.disabled = false;

    window.pairdocsAuthState = { session: null, profile: null };
    window.dispatchEvent(new CustomEvent('pairdocs:signed-out'));
  }

  function renderProfileUI(profile) {
    const {
      heroSection,
      authSection,
      navUserMenu,
      navUserAvatar,
      navUserUsername,
      dashboardUsername,
      dashboardFullname,
      onboardingModal
    } = getElements();

    if (heroSection) heroSection.classList.add('hidden');
    if (onboardingModal) onboardingModal.classList.remove('is-open');
    if (authSection) authSection.classList.remove('hidden');
    if (navUserMenu) navUserMenu.classList.remove('hidden');

    if (navUserUsername) {
      navUserUsername.textContent = `@${profile.username}`;
    }

    if (navUserAvatar) {
      navUserAvatar.onerror = function () {
        navUserAvatar.onerror = null;
        navUserAvatar.src = FALLBACK_AVATAR;
      };
      navUserAvatar.src = profile.avatar_url || FALLBACK_AVATAR;
      navUserAvatar.alt = profile.full_name
        ? `${profile.full_name} (@${profile.username})`
        : `@${profile.username}`;
    }

    if (dashboardUsername) {
      dashboardUsername.textContent = `@${profile.username}`;
    }

    if (dashboardFullname) {
      dashboardFullname.textContent = profile.full_name ? `, ${profile.full_name}` : '';
    }

    window.pairdocsAuthState = { session: currentSession, profile };
    window.dispatchEvent(
      new CustomEvent('pairdocs:authenticated', {
        detail: { session: currentSession, profile }
      })
    );
  }

  function openOnboardingModal() {
    const {
      heroSection,
      authSection,
      navUserMenu,
      onboardingModal,
      usernameInput,
      onboardingSubmitBtn
    } = getElements();

    if (heroSection) heroSection.classList.add('hidden');
    if (authSection) authSection.classList.add('hidden');
    if (navUserMenu) navUserMenu.classList.add('hidden');

    if (!onboardingModal) return;

    verifiedUsername = null;
    if (usernameInput) {
      usernameInput.value = '';
    }
    if (onboardingSubmitBtn) {
      onboardingSubmitBtn.disabled = true;
      onboardingSubmitBtn.textContent = 'Complete Setup';
    }
    setFeedback('3 to 20 lowercase letters, numbers, or underscores.', null);
    onboardingModal.classList.add('is-open');

    if (usernameInput) {
      setTimeout(function () {
        usernameInput.focus();
      }, 50);
    }
  }

  async function checkUsernameAvailability(candidate) {
    const { usernameInput, onboardingSubmitBtn } = getElements();
    const client = window.supabaseClient;
    if (!client) return false;

    const { data, error } = await client
      .from('profiles')
      .select('id')
      .eq('username', candidate)
      .maybeSingle();

    if (usernameInput && usernameInput.value.trim().toLowerCase() !== candidate) {
      return false;
    }

    if (error) {
      verifiedUsername = null;
      if (onboardingSubmitBtn) onboardingSubmitBtn.disabled = true;
      setFeedback('Could not check username availability. Please try again.', 'is-invalid');
      if (typeof window.showToast === 'function') {
        window.showToast('Network error checking username availability.', 'error');
      }
      return false;
    }

    if (data) {
      verifiedUsername = null;
      if (onboardingSubmitBtn) onboardingSubmitBtn.disabled = true;
      setFeedback(`@${candidate} is already taken.`, 'is-invalid');
      return false;
    }

    verifiedUsername = candidate;
    if (onboardingSubmitBtn) onboardingSubmitBtn.disabled = false;
    setFeedback(`@${candidate} is available.`, 'is-valid');
    return true;
  }

  function handleUsernameInput() {
    const { usernameInput, onboardingSubmitBtn } = getElements();
    if (!usernameInput) return;

    clearTimeout(availabilityTimer);
    verifiedUsername = null;

    const normalized = usernameInput.value.toLowerCase();
    if (usernameInput.value !== normalized) {
      usernameInput.value = normalized;
    }

    const candidate = normalized.trim();
    if (onboardingSubmitBtn) onboardingSubmitBtn.disabled = true;

    if (!candidate) {
      setFeedback('3 to 20 lowercase letters, numbers, or underscores.', null);
      return;
    }

    if (!USERNAME_REGEX.test(candidate)) {
      setFeedback(
        'Use 3 to 20 lowercase letters (a to z), numbers (0 to 9), or underscores (_).',
        'is-invalid'
      );
      return;
    }

    setFeedback(`Checking @${candidate}...`, 'is-checking');
    availabilityTimer = setTimeout(function () {
      checkUsernameAvailability(candidate);
    }, 300);
  }

  async function handleOnboardingSubmit(event) {
    event.preventDefault();

    const { usernameInput, onboardingSubmitBtn } = getElements();
    const client = window.supabaseClient;
    if (!client || !currentSession || !usernameInput) return;

    const candidate = usernameInput.value.trim().toLowerCase();
    if (!USERNAME_REGEX.test(candidate)) {
      setFeedback(
        'Use 3 to 20 lowercase letters (a to z), numbers (0 to 9), or underscores (_).',
        'is-invalid'
      );
      return;
    }

    if (onboardingSubmitBtn) {
      onboardingSubmitBtn.disabled = true;
      onboardingSubmitBtn.textContent = 'Saving...';
    }

    const isAvailable =
      verifiedUsername === candidate || (await checkUsernameAvailability(candidate));

    if (!isAvailable) {
      if (onboardingSubmitBtn) {
        onboardingSubmitBtn.textContent = 'Complete Setup';
      }
      return;
    }

    const meta = currentSession.user.user_metadata || {};
    const fullName = meta.full_name || meta.name || null;
    const avatarUrl = meta.avatar_url || meta.picture || null;

    const { data: insertedProfile, error } = await client
      .from('profiles')
      .insert({
        id: currentSession.user.id,
        username: candidate,
        full_name: fullName,
        avatar_url: avatarUrl
      })
      .select('id, username, full_name, avatar_url')
      .single();

    if (error) {
      verifiedUsername = null;
      if (onboardingSubmitBtn) {
        onboardingSubmitBtn.disabled = false;
        onboardingSubmitBtn.textContent = 'Complete Setup';
      }
      if (error.code === '23505') {
        const msg = `@${candidate} was just taken. Please choose another.`;
        setFeedback(msg, 'is-invalid');
        if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      } else {
        const msg = error.message || 'Failed to save username. Please try again.';
        setFeedback(msg, 'is-invalid');
        if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      }
      return;
    }

    if (typeof window.showToast === 'function') {
      window.showToast(`Welcome to PairDocs, @${insertedProfile.username}!`, 'success');
    }
    renderProfileUI(insertedProfile);
  }

  async function syncAuthSession(session) {
    const seq = ++authCheckSeq;
    currentSession = session || null;

    if (!currentSession || !currentSession.user) {
      setLoggedOutUI();
      return;
    }

    const { heroSection } = getElements();
    if (heroSection) heroSection.classList.add('hidden');

    const client = window.supabaseClient;
    if (!client) return;

    const { data: profile, error } = await client
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .eq('id', currentSession.user.id)
      .maybeSingle();

    if (seq !== authCheckSeq) return;

    if (error) {
      const msg = 'Unable to load your profile. Please try signing in again.';
      showAuthError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      setLoggedOutUI();
      return;
    }

    if (!profile) {
      openOnboardingModal();
      return;
    }

    renderProfileUI(profile);
  }

  async function handleGoogleSignIn() {
    const client = window.supabaseClient;
    if (!client) {
      showAuthError('Supabase client is not initialized.');
      return;
    }

    showAuthError('');
    const { googleSigninBtn } = getElements();
    if (googleSigninBtn) googleSigninBtn.disabled = true;

    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin + '/index.html'
      }
    });

    if (error) {
      if (googleSigninBtn) googleSigninBtn.disabled = false;
      const msg = error.message || 'Google Sign-In failed. Please try again.';
      showAuthError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
    }
  }

  async function handleSignOut() {
    const client = window.supabaseClient;
    if (!client) return;

    const { signoutBtn } = getElements();
    if (signoutBtn) signoutBtn.disabled = true;

    const { error } = await client.auth.signOut();

    if (signoutBtn) signoutBtn.disabled = false;
    if (error) {
      const msg = error.message || 'Sign out failed.';
      showAuthError(msg);
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      return;
    }

    await syncAuthSession(null);
  }

  function initAuth() {
    const client = window.supabaseClient;
    if (!client) return;

    const {
      googleSigninBtn,
      signoutBtn,
      onboardingForm,
      usernameInput,
      onboardingModal
    } = getElements();

    if (googleSigninBtn) {
      googleSigninBtn.addEventListener('click', handleGoogleSignIn);
    }

    if (signoutBtn) {
      signoutBtn.addEventListener('click', handleSignOut);
    }

    if (usernameInput) {
      usernameInput.addEventListener('input', handleUsernameInput);
    }

    if (onboardingForm) {
      onboardingForm.addEventListener('submit', handleOnboardingSubmit);
    }

    // Keep onboarding modal strictly non-dismissible via Escape key
    if (onboardingModal) {
      document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && onboardingModal.classList.contains('is-open')) {
          event.preventDefault();
          event.stopPropagation();
        }
      });
    }

    client.auth.onAuthStateChange(function (_event, session) {
      syncAuthSession(session);
    });

    client.auth.getSession().then(function ({ data, error }) {
      if (error) {
        setLoggedOutUI();
        return;
      }
      syncAuthSession(data ? data.session : null);
    });
  }

  document.addEventListener('DOMContentLoaded', initAuth);
})();
