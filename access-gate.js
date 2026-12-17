import { initializeApp, getApp, getApps } from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signOut,
  setPersistence,
  browserLocalPersistence
} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';
import { firebaseConfig, adminEmail } from './firebase-config.js';

const gate = document.getElementById('maintenanceGate');
const normalizedAdminEmail = String(adminEmail || '').trim().toLowerCase();

function clearPrivateVideoCaches() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('gns-shared-video-cache-v1:')) localStorage.removeItem(key);
    }
    localStorage.removeItem('gns-shared-video-cache-active-uid');
  } catch (_) { /* Storage may be unavailable in private browsing. */ }
  try { sessionStorage.removeItem('gns-shared-video-cache-active-uid'); } catch (_) { /* Optional cache cleanup. */ }
}
const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
const configured = requiredKeys.every((key) => {
  const value = String(firebaseConfig?.[key] || '').trim();
  return value && !/PASTE_|YOUR_PROJECT_ID|YOUR_/i.test(value);
}) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizedAdminEmail);

if (gate) gate.classList.remove('hidden');

// Send the administrator back to the exact page they originally requested.
const maintenanceLogin = gate?.querySelector('.maintenance-login');
if (maintenanceLogin) {
  const next = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const loginUrl = new URL('login.html', window.location.href);
  loginUrl.searchParams.set('next', next);
  maintenanceLogin.href = `${loginUrl.pathname}${loginUrl.search}`;
}

if (configured) {
  const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const auth = getAuth(firebaseApp);
  await setPersistence(auth, browserLocalPersistence).catch((error) => {
    console.warn('Could not set browser-local Admin persistence:', error);
  });

  let fullAppLoaded = false;
  onAuthStateChanged(auth, async (user) => {
    const authorised = Boolean(user)
      && String(user.email || '').trim().toLowerCase() === normalizedAdminEmail
      && user.emailVerified === true;

    if (!authorised) {
      if (gate) gate.classList.remove('hidden');
      clearPrivateVideoCaches();
      if (user) {
        try { await signOut(auth); } catch (error) {
          console.warn('Could not sign out a non-admin account:', error);
        }
      }
      return;
    }

    if (gate) gate.classList.add('hidden');
    if (!fullAppLoaded) {
      fullAppLoaded = true;
      try {
        await import('./app.js');
      } catch (error) {
        fullAppLoaded = false;
        if (gate) gate.classList.remove('hidden');
        console.error('GNS Class Library could not start:', error);
      }
    }
  });
}
