import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut
} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';
import { firebaseConfig, adminEmail } from './firebase-config.js';

const loginButton = document.getElementById('googleAdminLogin');
const statusElement = document.getElementById('loginStatus');
const configuredAdminEmail = String(adminEmail || '').trim().toLowerCase();
const GOOGLE_PROVIDER_ID = 'google.com';
const ALLOWED_PAGES = new Set([
  'index.html', 'library.html', 'subjects.html', 'about.html',
  'add-video.html', 'main-playlist.html', 'playlist.html',
  'watch.html', 'unlock-video.html'
]);

let auth = null;
let busy = false;
let navigationStarted = false;

function canonicalEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  // Gmail ignores dots in the local part. This accepts only the same Gmail mailbox.
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return `${local.replace(/\./g, '')}@gmail.com`;
  }
  return email;
}

const allowedAdminIdentity = canonicalEmail(configuredAdminEmail);

function setStatus(message, type = 'info') {
  if (!statusElement) return;
  statusElement.textContent = message;
  statusElement.dataset.kind = type;
}

function setBusy(value) {
  busy = value;
  if (loginButton) loginButton.disabled = value;
  if (loginButton) loginButton.setAttribute('aria-busy', String(value));
}

function hasGoogleProvider(user) {
  return Array.isArray(user?.providerData) &&
    user.providerData.some((provider) => provider.providerId === GOOGLE_PROVIDER_ID);
}

function destinationAfterLogin() {
  // Cloudflare Pages serves clean URLs (for example /login). Treat the site's
  // root path as a valid return target instead of falling back to /index.html.
  const home = new URL('./', window.location.href);
  const raw = new URLSearchParams(window.location.search).get('next') || '';
  if (!raw || raw === '/') return home.href;

  try {
    const target = new URL(raw, window.location.href);
    const basePath = home.pathname;
    const targetFile = target.pathname.split('/').pop();
    if (
      target.origin === window.location.origin &&
      target.pathname.startsWith(basePath) &&
      (ALLOWED_PAGES.has(targetFile) || target.pathname === basePath)
    ) {
      return `${target.pathname}${target.search}${target.hash}`;
    }
  } catch (_) {
    // Use the site's home page when the requested return path is invalid.
  }
  return home.href;
}

function firebaseErrorMessage(error) {
  const code = error?.code || 'unknown';
  const messages = {
    'auth/unauthorized-domain': `Firebase has not authorised this website address (${window.location.hostname}). In Firebase Authentication → Settings → Authorized domains, add the exact host: ${window.location.hostname} (without https://).`,
    'auth/operation-not-allowed': 'Google sign-in is disabled in Firebase. Enable Google under Authentication → Sign-in method.',
    'auth/popup-blocked': 'The browser blocked the Google sign-in popup. Trying full-page Google sign-in instead…',
    'auth/popup-closed-by-user': 'The Google sign-in window closed before authentication finished. The login page is still open; press Continue with Google and complete the Google sign-in.',
    'auth/cancelled-popup-request': 'Another Google sign-in popup is already active. Close it, then try again.',
    'auth/network-request-failed': 'Could not reach Google or Firebase. Check the internet connection and try again.',
    'auth/invalid-api-key': 'The Firebase API key in firebase-config.js is invalid. Check Project settings → General → Your apps.',
    'auth/app-not-authorized': 'Firebase rejected this app. Check the Firebase project API key restrictions and Authorized domains.',
    'auth/web-storage-unsupported': 'This browser is blocking the site storage Firebase needs. Allow cookies/site data and retry.',
    'auth/redirect-cancelled-by-user': 'Google sign-in was cancelled. Press Continue with Google to try again.'
  };
  return `${messages[code] || `Google sign-in failed (${code}).`} `;
}

async function rejectNonAdmin(user) {
  const actualEmail = String(user?.email || '(Google did not return an email address)');
  const isAllowedEmail = canonicalEmail(actualEmail) === allowedAdminIdentity;
  const isGoogle = hasGoogleProvider(user);
  const isVerified = user?.emailVerified === true;

  if (isAllowedEmail && isGoogle && isVerified) return false;

  try {
    if (auth?.currentUser) await signOut(auth);
  } catch (error) {
    console.warn('Could not sign out the unauthorised account:', error);
  }

  const reasons = [];
  if (!isAllowedEmail) reasons.push('This Google account is not authorised for this website.');
  if (!isGoogle) reasons.push('Please sign in using Google.');
  if (!isVerified) reasons.push('Google did not confirm this account as verified.');
  setStatus(`${reasons.join(' ')} The login page will remain open so you can choose another account.`, 'error');
  return true;
}

async function acceptAdmin(user) {
  if (!user || navigationStarted) return false;

  // Refresh the Firebase user before making the allow/deny decision.
  await user.reload();
  const freshUser = auth.currentUser || user;
  const rejected = await rejectNonAdmin(freshUser);
  if (rejected) return false;

  navigationStarted = true;
  setStatus('Administrator verified. Opening GNS Class Library…', 'success');
  window.location.replace(destinationAfterLogin());
  return true;
}

function waitForInitialAuthState() {
  return new Promise((resolve, reject) => {
    let unsubscribe = null;
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      if (unsubscribe) unsubscribe();
      callback(value);
    };
    unsubscribe = onAuthStateChanged(
      auth,
      (user) => finish(resolve, user),
      (error) => finish(reject, error)
    );
    // Handle an implementation that invokes the first callback synchronously.
    if (settled && unsubscribe) unsubscribe();
  });
}

function makeGoogleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  provider.addScope('email');
  return provider;
}

async function initialise() {
  if (!loginButton || !statusElement) return;

  const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const firebaseConfigured = requiredKeys.every((key) =>
    String(firebaseConfig?.[key] || '').trim() &&
    !/PASTE_|YOUR_PROJECT_ID|YOUR_/i.test(String(firebaseConfig[key]))
  );
  const emailConfigured = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(configuredAdminEmail);

  if (!firebaseConfigured || !emailConfigured) {
    setStatus('Firebase setup is incomplete. Check firebase-config.js and make sure adminEmail contains the correct Admin Gmail address.', 'error');
    loginButton.disabled = true;
    return;
  }

  setStatus('Choose the administrator Google account to continue.');

  try {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    await setPersistence(auth, browserLocalPersistence);

    // Complete a same-tab redirect only when the popup was blocked by the browser.
    const redirectResult = await getRedirectResult(auth);
    if (redirectResult?.user) {
      const accepted = await acceptAdmin(redirectResult.user);
      if (accepted) return;
    }

    // Restore a previously saved session once. Do not keep a competing auth listener
    // running during signInWithPopup; that can sign the account out before the popup
    // promise returns and make the login page appear to close unexpectedly.
    const existingUser = await waitForInitialAuthState();
    if (existingUser) {
      const accepted = await acceptAdmin(existingUser);
      if (accepted) return;
    }
  } catch (error) {
    console.error('Admin Google login initialisation failed:', error);
    setStatus(firebaseErrorMessage(error), 'error');
  }

  loginButton.addEventListener('click', async () => {
    if (busy || !auth || navigationStarted) return;
    setBusy(true);
    setStatus('Opening Google account selection…');

    try {
      const result = await signInWithPopup(auth, makeGoogleProvider());
      const accepted = await acceptAdmin(result.user);
      if (!accepted && !navigationStarted) setBusy(false);
    } catch (error) {
      console.error('Admin Google sign-in failed:', error);
      if (error?.code === 'auth/popup-blocked' || error?.code === 'auth/operation-not-supported-in-this-environment') {
        try {
          setStatus('Popup was blocked. Continuing with Google in this tab…');
          await signInWithRedirect(auth, makeGoogleProvider());
          return;
        } catch (redirectError) {
          console.error('Google redirect fallback failed:', redirectError);
          setStatus(firebaseErrorMessage(redirectError), 'error');
        }
      } else {
        setStatus(firebaseErrorMessage(error), 'error');
      }
      setBusy(false);
    }
  });
}

initialise().catch((error) => {
  console.error('Unexpected Admin login error:', error);
  setStatus(firebaseErrorMessage(error), 'error');
  setBusy(false);
});
