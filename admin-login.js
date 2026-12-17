import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  signInWithRedirect,
  signOut
} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';
import { firebaseConfig, adminEmail } from './firebase-config.js';

const button = document.getElementById('googleAdminLogin');
const statusEl = document.getElementById('loginStatus');
const ADMIN_EMAIL = String(adminEmail || '').trim().toLowerCase();
const GOOGLE_PROVIDER_ID = 'google.com';
const ALLOWED_PAGES = new Set([
  'index.html', 'library.html', 'subjects.html', 'about.html',
  'add-video.html', 'main-playlist.html', 'playlist.html',
  'watch.html', 'unlock-video.html'
]);

let auth;
let handlingUser = false;
let redirectStarted = false;
let navigationStarted = false;
const checkedUsers = new Set();

function showStatus(message, kind = 'info') {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.dataset.kind = kind;
}

function destinationAfterLogin() {
  const fallback = new URL('index.html', window.location.href);
  const raw = new URLSearchParams(window.location.search).get('next');
  if (!raw) return fallback.href;

  try {
    const target = new URL(raw, window.location.href);
    const basePath = new URL('.', window.location.href).pathname;
    const file = target.pathname.split('/').pop();
    if (
      target.origin === window.location.origin &&
      target.pathname.startsWith(basePath) &&
      ALLOWED_PAGES.has(file)
    ) {
      return `${target.pathname}${target.search}${target.hash}`;
    }
  } catch (error) {
    console.warn('Invalid post-login destination; using the home page.', error);
  }
  return fallback.href;
}

function hasGoogleProvider(user) {
  return Array.isArray(user?.providerData) &&
    user.providerData.some((provider) => provider.providerId === GOOGLE_PROVIDER_ID);
}

async function verifyAdminAndContinue(user) {
  if (!user || handlingUser || navigationStarted || checkedUsers.has(user.uid)) return;
  handlingUser = true;
  checkedUsers.add(user.uid);
  if (button) button.disabled = true;
  showStatus('Checking the Google account…');

  try {
    // Refresh Firebase's user record before checking the email and verification state.
    await user.reload();
    const currentUser = auth.currentUser || user;
    await currentUser.getIdToken(true);

    const email = String(currentUser.email || '').trim().toLowerCase();
    const isAllowed = email === ADMIN_EMAIL &&
      currentUser.emailVerified === true &&
      hasGoogleProvider(currentUser);

    if (!isAllowed) {
      await signOut(auth);
      showStatus(
        'Access denied. Use the authorised Google account: ' + ADMIN_EMAIL,
        'error'
      );
      if (button) button.disabled = false;
      return;
    }

    showStatus('Administrator verified. Opening GNS Class Library…', 'success');
    navigationStarted = true;
    window.location.replace(destinationAfterLogin());
  } catch (error) {
    console.error('Could not verify the administrator Google account:', error);
    showStatus(errorMessage(error), 'error');
    if (button) button.disabled = false;
  } finally {
    handlingUser = false;
  }
}

function errorMessage(error) {
  const code = error?.code || '';
  const messages = {
    'auth/unauthorized-domain': `Firebase blocked this website. Add "${window.location.hostname}" in Firebase Authentication → Settings → Authorized domains.`,
    'auth/operation-not-allowed': 'Google sign-in is disabled. Enable Google in Firebase Authentication → Sign-in method.',
    'auth/network-request-failed': 'Could not connect to Google/Firebase. Check your internet connection.',
    'auth/web-storage-unsupported': 'This browser blocks the storage needed for Google login. Enable cookies/site data and try again.',
    'auth/redirect-cancelled-by-user': 'Google sign-in was cancelled. Press Continue with Google to try again.',
    'auth/redirect-operation-pending': 'A Google sign-in is already in progress. Finish it in the Google page first.',
    'auth/invalid-api-key': 'Firebase API key is invalid. Check firebase-config.js.',
    'auth/app-not-authorized': 'This domain is not authorised for this Firebase project. Check Firebase project settings.'
  };
  return messages[code] || `Google sign-in failed (${code || 'unknown error'}). Check Firebase Authentication settings and the browser Console.`;
}

async function start() {
  if (!button || !statusEl) return;

  const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const configured = requiredKeys.every((key) => String(firebaseConfig?.[key] || '').trim()) &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ADMIN_EMAIL);

  if (!configured) {
    showStatus('Firebase configuration is incomplete. Check firebase-config.js.', 'error');
    button.disabled = true;
    return;
  }

  try {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    await setPersistence(auth, browserLocalPersistence);

    // A user returning from Google's redirect is verified here first.
    const result = await getRedirectResult(auth);
    if (result?.user) {
      await verifyAdminAndContinue(result.user);
    } else if (auth.currentUser) {
      // Restore an Admin session. A cached non-admin session is signed out, then the
      // Google button remains available for the correct account.
      await verifyAdminAndContinue(auth.currentUser);
    }

    onAuthStateChanged(auth, (user) => {
      if (user) void verifyAdminAndContinue(user);
    });
  } catch (error) {
    console.error('Google Admin login initialisation failed:', error);
    showStatus(errorMessage(error), 'error');
  }

  button.addEventListener('click', async () => {
    if (redirectStarted || !auth) return;
    redirectStarted = true;
    button.disabled = true;
    showStatus('Taking you to Google sign-in…');

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithRedirect(auth, provider);
    } catch (error) {
      redirectStarted = false;
      button.disabled = false;
      console.error('Could not start Google redirect sign-in:', error);
      showStatus(errorMessage(error), 'error');
    }
  });
}

start();
