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
const configuredAdminEmail = String(adminEmail || '').trim().toLowerCase();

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

function isGoogleProvider(user) {
  return Array.isArray(user?.providerData) && user.providerData.some((item) => item.providerId === 'google.com');
}

function clearPrivateVideoCaches() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('gns-shared-video-cache-v1:')) localStorage.removeItem(key);
    }
    localStorage.removeItem('gns-shared-video-cache-active-uid');
  } catch (_) { /* Storage may be unavailable in private browsing. */ }
  try { sessionStorage.removeItem('gns-shared-video-cache-active-uid'); } catch (_) { /* Optional cache cleanup. */ }
}

const adminIdentity = canonicalEmail(configuredAdminEmail);
const requiredKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
const configured = requiredKeys.every((key) => {
  const value = String(firebaseConfig?.[key] || '').trim();
  return value && !/PASTE_|YOUR_PROJECT_ID|YOUR_/i.test(value);
}) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(configuredAdminEmail);

if (gate) gate.classList.remove('hidden');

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
    console.warn('Could not set browser-local Admin persistence; using Firebase default persistence:', error);
  });

  let fullAppLoaded = false;
  onAuthStateChanged(auth, async (user) => {
    const authorised = Boolean(user)
      && canonicalEmail(user.email) === adminIdentity
      && user.emailVerified === true
      && isGoogleProvider(user);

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
