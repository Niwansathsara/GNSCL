import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  setPersistence,
  browserLocalPersistence,
  GoogleAuthProvider
} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';
import { firebaseConfig, adminEmail } from './firebase-config.js';

const $ = (id) => document.getElementById(id);
const modal = $('userAuthModal');
const form = $('userAuthForm');
const emailInput = $('userAuthEmail');
const passwordInput = $('userAuthPassword');
const message = $('userAuthMessage');
const submitButton = $('userAuthSubmit');
const googleButton = $('userAuthGoogleBtn');
const resetButton = $('userAuthReset');
const closeButton = $('userAuthCloseIcon');
const admin = String(adminEmail || '').trim().toLowerCase();
const ACCESS_MESSAGE = 'Website is temporarily unavailable due to a system update.';
const allowedPages = new Set([
  'index.html', 'library.html', 'subjects.html', 'about.html',
  'add-video.html', 'main-playlist.html', 'playlist.html',
  'watch.html', 'unlock-video.html'
]);
let auth = null;
let busy = false;
let authMethod = '';

function setMessage(text, type = 'error') {
  if (!message) return;
  message.textContent = text;
  message.classList.toggle('is-error', type === 'error');
  message.classList.toggle('is-success', type === 'success');
}

function openModal() {
  modal?.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (emailInput) {
    emailInput.value = adminEmail;
    emailInput.readOnly = true;
    emailInput.setAttribute('aria-readonly', 'true');
  }
}

function closeLogin() {
  const url = new URL('index.html', window.location.href);
  window.location.replace(url.href);
}

function safeDestination() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('next') || 'index.html';
  try {
    const target = new URL(raw, window.location.href);
    const basePath = new URL('.', window.location.href).pathname;
    const file = target.pathname.split('/').pop();
    if (target.origin === window.location.origin && target.pathname.startsWith(basePath) && allowedPages.has(file)) {
      return `${target.pathname}${target.search}${target.hash}`;
    }
  } catch (_) {
    // Fall back to the home page when the return path is malformed.
  }
  return new URL('index.html', window.location.href).href;
}

function isAdmin(user) {
  return Boolean(user)
    && String(user.email || '').trim().toLowerCase() === admin
    && user.emailVerified === true;
}

function errorText(error) {
  const code = error?.code || '';
  const messages = {
    'auth/invalid-credential': 'Email or password is incorrect. Check the Admin password, or use Continue with Google if this account was created with Google.',
    'auth/invalid-login-credentials': 'Email or password is incorrect. Check the Admin password, or use Continue with Google if this account was created with Google.',
    'auth/user-not-found': 'The Admin account was not found in this Firebase project. Add this exact email under Firebase Authentication → Users, or use Google sign-in if it is already registered.',
    'auth/wrong-password': 'The Admin password is incorrect. Use Forgot password to reset it.',
    'auth/user-disabled': 'The Admin account is disabled in Firebase Authentication. Enable it in Firebase Console → Authentication → Users.',
    'auth/too-many-requests': 'Too many sign-in attempts. Wait a little and try again.',
    'auth/network-request-failed': 'Could not connect to Firebase. Check your internet connection and try again.',
    'auth/operation-not-allowed': 'The selected sign-in method is disabled. Enable Email/Password or Google in Firebase Authentication → Sign-in method.',
    'auth/unauthorized-domain': `This website domain is not authorised. Add ${window.location.hostname} in Firebase Authentication → Settings → Authorized domains.`,
    'auth/popup-blocked': 'The browser blocked the Google sign-in window. Allow pop-ups for this website and try again.',
    'auth/popup-closed-by-user': 'The Google sign-in window was closed before login finished.',
    'auth/cancelled-popup-request': 'Another Google sign-in window is already open. Close it and try again.'
  };
  return messages[code] || `Sign-in failed (${code || 'unknown error'}). Check Firebase Authentication settings and try again.`;
}

function setBusy(value, method = '') {
  busy = value;
  authMethod = method;
  if (submitButton) submitButton.disabled = value;
  if (googleButton) googleButton.disabled = value;
  if (resetButton) resetButton.disabled = value;
}

async function init() {
  openModal();

  const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const configured = requiredKeys.every((key) => String(firebaseConfig?.[key] || '').trim())
    && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin);

  if (!configured) {
    setMessage('Firebase configuration is incomplete. Check firebase-config.js.', 'error');
    return;
  }

  try {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    await setPersistence(auth, browserLocalPersistence);
  } catch (error) {
    console.error('Admin login initialisation failed:', error);
    setMessage(`Firebase could not start: ${error.message || error.code || 'unknown error'}`, 'error');
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      openModal();
      return;
    }

    if (isAdmin(user)) {
      setMessage('Administrator verified. Opening the website…', 'success');
      window.location.replace(safeDestination());
      return;
    }

    // During Email/Password login the submit handler sends a verification email
    // for the exact Admin account before signing it out.
    if (authMethod === 'password' && String(user.email || '').trim().toLowerCase() === admin && !user.emailVerified) {
      return;
    }

    try { await signOut(auth); } catch (error) {
      console.warn('Could not sign out an unauthorised account:', error);
    }
    openModal();
    setMessage(ACCESS_MESSAGE, 'error');
  });

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || !auth) return;
      const typedEmail = String(emailInput?.value || '').trim().toLowerCase();
      if (typedEmail !== admin) {
        setMessage(ACCESS_MESSAGE, 'error');
        return;
      }

      setBusy(true, 'password');
      setMessage('Checking administrator account…', 'success');
      try {
        const credential = await signInWithEmailAndPassword(auth, admin, passwordInput?.value || '');
        if (!credential.user.emailVerified) {
          let verificationSent = false;
          try {
            await sendEmailVerification(credential.user);
            verificationSent = true;
          } catch (verificationError) {
            console.warn('Could not send Admin verification email:', verificationError);
          }
          await signOut(auth);
          setMessage(
            verificationSent
              ? `The Admin email is not verified. A verification link was sent to ${admin}. Verify it, then sign in again.`
              : `The Admin email is not verified. Open Firebase Authentication → Users and verify ${admin}, then sign in again.`,
            'error'
          );
          return;
        }
        setMessage('Administrator verified. Opening the website…', 'success');
        window.location.replace(safeDestination());
      } catch (error) {
        console.error('Admin email/password sign-in failed:', error);
        setMessage(errorText(error), 'error');
      } finally {
        setBusy(false);
      }
    });
  }

  googleButton?.addEventListener('click', async () => {
    if (busy || !auth) return;
    setBusy(true, 'google');
    setMessage('Opening Google account selection…', 'success');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account', login_hint: adminEmail });
      const credential = await signInWithPopup(auth, provider);
      if (!isAdmin(credential.user)) {
        await signOut(auth);
        setMessage(ACCESS_MESSAGE, 'error');
        return;
      }
      setMessage('Administrator verified. Opening the website…', 'success');
      window.location.replace(safeDestination());
    } catch (error) {
      console.error('Admin Google sign-in failed:', error);
      setMessage(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  });

  resetButton?.addEventListener('click', async () => {
    if (busy || !auth) return;
    setBusy(true, 'reset');
    try {
      await sendPasswordResetEmail(auth, admin);
      setMessage(`Password reset instructions have been sent to ${admin}, if an Email/Password account exists.`, 'success');
    } catch (error) {
      console.error('Admin password reset failed:', error);
      setMessage(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  });

  closeButton?.addEventListener('click', closeLogin);
  modal?.addEventListener('click', (event) => {
    if (event.target === modal) closeLogin();
  });
}

init();
