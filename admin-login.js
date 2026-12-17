import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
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
const ACCESS_MESSAGE = 'Website is temporarily unavailable due to a system update.';
const configuredAdminEmail = String(adminEmail || '').trim().toLowerCase();

// Gmail ignores dots in the part before @. Treat dotted and undotted spellings
// of the same Gmail mailbox as one administrator identity.
function canonicalEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return `${local.replace(/\./g, '')}@gmail.com`;
  }
  return email;
}

const adminIdentity = canonicalEmail(configuredAdminEmail);
const allowedPages = new Set([
  'index.html', 'library.html', 'subjects.html', 'about.html',
  'add-video.html', 'main-playlist.html', 'playlist.html',
  'watch.html', 'unlock-video.html'
]);
let auth = null;
let busy = false;

function setMessage(text, type = 'error') {
  if (!message) return;
  message.textContent = text;
  message.classList.toggle('is-error', type === 'error');
  message.classList.toggle('is-success', type === 'success');
}

function openModal() {
  modal?.classList.remove('hidden');
  if (emailInput) {
    // Do not lock this field: Firebase may store the same Gmail mailbox with dots.
    if (!emailInput.value.trim()) emailInput.value = configuredAdminEmail;
    emailInput.readOnly = false;
    emailInput.removeAttribute('aria-readonly');
  }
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
    && canonicalEmail(user.email) === adminIdentity
    && user.emailVerified === true;
}

function setBusy(value) {
  busy = value;
  if (submitButton) submitButton.disabled = value;
  if (googleButton) googleButton.disabled = value;
  if (resetButton) resetButton.disabled = value;
}

function errorText(error) {
  const code = error?.code || '';
  const messages = {
    'auth/invalid-credential': 'Email or password is incorrect. For Google accounts, use “Continue with Google”.',
    'auth/invalid-login-credentials': 'Email or password is incorrect. For Google accounts, use “Continue with Google”.',
    'auth/user-not-found': 'This Admin account does not exist in this Firebase project. Check Firebase Authentication → Users.',
    'auth/wrong-password': 'The Admin password is incorrect. Use “Forgot password?” to reset it.',
    'auth/user-disabled': 'The Admin account is disabled. Enable it in Firebase Authentication → Users.',
    'auth/too-many-requests': 'Too many sign-in attempts. Wait a little and try again.',
    'auth/network-request-failed': 'Could not connect to Firebase. Check your internet connection and try again.',
    'auth/operation-not-allowed': 'The sign-in provider is disabled. Enable Email/Password or Google in Firebase Authentication → Sign-in method.',
    'auth/unauthorized-domain': `Firebase is blocking this website domain. In Firebase Authentication → Settings → Authorized domains, add: ${window.location.hostname}`,
    'auth/popup-blocked': 'The browser blocked the Google sign-in popup. Google sign-in will now switch to a full-page redirect.',
    'auth/popup-closed-by-user': 'The Google sign-in window was closed before login finished.',
    'auth/cancelled-popup-request': 'A previous Google sign-in window is still active. Close it and try again.',
    'auth/invalid-api-key': 'The Firebase API key is invalid. Check firebase-config.js against Project settings → General → Your apps.',
    'auth/app-not-authorized': 'This website is not authorised for the Firebase project. Check Firebase API key restrictions and authorised domains.'
  };
  return messages[code] || `Sign-in failed (${code || 'unknown error'}). Open the browser Console for details, then check Firebase Authentication settings.`;
}

async function finishAdminLogin(user) {
  if (!isAdmin(user)) {
    try { await signOut(auth); } catch (error) {
      console.warn('Could not sign out an unauthorised account:', error);
    }
    openModal();
    setMessage(ACCESS_MESSAGE, 'error');
    return false;
  }

  setMessage('Administrator verified. Opening the website…', 'success');
  window.location.replace(safeDestination());
  return true;
}

async function init() {
  openModal();

  const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const configured = requiredKeys.every((key) => String(firebaseConfig?.[key] || '').trim())
    && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(configuredAdminEmail);

  if (!configured) {
    setMessage('Firebase configuration is incomplete. Check firebase-config.js.', 'error');
    return;
  }

  try {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    await setPersistence(auth, browserLocalPersistence).catch((error) => {
      console.warn('Could not set browser-local persistence; using Firebase default persistence:', error);
    });

    // Complete a Google redirect sign-in if the browser returned from Google.
    const redirectResult = await getRedirectResult(auth);
    if (redirectResult?.user) {
      await finishAdminLogin(redirectResult.user);
      return;
    }

    // Restore a session from another page without registering a competing auth listener.
    const existingUser = await new Promise((resolve, reject) => {
      let unsubscribe = () => {};
      unsubscribe = onAuthStateChanged(auth, (user) => {
        unsubscribe();
        resolve(user);
      }, reject);
    });
    if (existingUser) {
      const accepted = await finishAdminLogin(existingUser);
      if (accepted) return;
    }
  } catch (error) {
    console.error('Admin login initialisation failed:', error);
    setMessage(errorText(error), 'error');
  }

  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || !auth) return;

      const typedEmail = String(emailInput?.value || '').trim().toLowerCase();
      if (!typedEmail || canonicalEmail(typedEmail) !== adminIdentity) {
        setMessage(ACCESS_MESSAGE, 'error');
        return;
      }

      setBusy(true);
      setMessage('Checking administrator account…', 'success');
      try {
        // Use the exact spelling stored in Firebase Auth; Gmail dot variants are accepted
        // as the same mailbox by the administrator identity check above.
        const credential = await signInWithEmailAndPassword(auth, typedEmail, passwordInput?.value || '');
        if (!credential.user.emailVerified) {
          let sent = false;
          try {
            await sendEmailVerification(credential.user);
            sent = true;
          } catch (verificationError) {
            console.warn('Could not send Admin verification email:', verificationError);
          }
          await signOut(auth);
          setMessage(
            sent
              ? `The administrator email is not verified yet. A verification link was sent to ${typedEmail}. Open that email, verify it, then sign in again.`
              : `The administrator email is not verified. In Firebase Authentication → Users, open this account and verify its email: ${typedEmail}.`,
            'error'
          );
          return;
        }
        await finishAdminLogin(credential.user);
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
    setBusy(true);
    setMessage('Opening Google account selection…', 'success');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const credential = await signInWithPopup(auth, provider);
      await finishAdminLogin(credential.user);
    } catch (error) {
      console.error('Admin Google sign-in failed:', error);
      if (error?.code === 'auth/popup-blocked' || error?.code === 'auth/operation-not-supported-in-this-environment') {
        try {
          const provider = new GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError) {
          console.error('Admin Google redirect sign-in failed:', redirectError);
          setMessage(errorText(redirectError), 'error');
        }
      } else {
        setMessage(errorText(error), 'error');
      }
    } finally {
      setBusy(false);
    }
  });

  resetButton?.addEventListener('click', async () => {
    if (busy || !auth) return;
    const typedEmail = String(emailInput?.value || '').trim().toLowerCase();
    if (!typedEmail || canonicalEmail(typedEmail) !== adminIdentity) {
      setMessage(ACCESS_MESSAGE, 'error');
      return;
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, typedEmail);
      setMessage(`Password reset instructions were sent to ${typedEmail}, if an Email/Password account exists.`, 'success');
    } catch (error) {
      console.error('Admin password reset failed:', error);
      setMessage(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  });

  closeButton?.addEventListener('click', () => {
    window.location.replace(new URL('index.html', window.location.href).href);
  });
}

init();
