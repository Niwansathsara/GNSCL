import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js";
import { firebaseConfig, adminEmail } from "./firebase-config.js";

(async () => {
  "use strict";

  const ADMIN_EMAIL = String(adminEmail || "").trim().toLowerCase();
  const LOGIN_PAGE = (document.body?.dataset.pageRoute || "") === "login"
    || /(?:^|\/)login\.html$/i.test(location.pathname);
  const ROUTES = new Set([
    "index.html", "library.html", "subjects.html", "about.html",
    "add-video.html", "main-playlist.html", "playlist.html",
    "watch.html", "unlock-video.html"
  ]);
  const rootPath = new URL("./", location.href).pathname;
  const params = new URLSearchParams(location.search);
  const gate = document.getElementById("gns-access-gate");
  const loginPanel = document.getElementById("gns-login-panel");
  const loginLoading = document.getElementById("gns-login-loading");
  const loginButton = document.getElementById("gns-google-login");
  const loginStatus = document.getElementById("gns-login-status");
  let appStarted = false;
  let denialMessage = "";
  let authInstance = null;
  let authObserverStarted = false;
  let lastHandledUid = null;
  let handling = Promise.resolve();
  const ADMIN_SESSION_HINT = "gns-admin-verified-session-v1";

  function rememberVerifiedAdminSession() {
    // This sessionStorage marker only avoids repeating the full-screen loading UI on
    // subsequent page navigations in the same tab; Firebase Auth remains the authority.
    try { sessionStorage.setItem(ADMIN_SESSION_HINT, "1"); } catch (_) { /* Firebase remains the authority. */ }
  }

  function forgetVerifiedAdminSession() {
    try { sessionStorage.removeItem(ADMIN_SESSION_HINT); } catch (_) { /* Firebase remains the authority. */ }
    document.documentElement.classList.remove("gns-auth-quiet-check");
  }

  const firebaseReady = ["apiKey", "authDomain", "projectId", "appId"].every((key) => {
    const value = String(firebaseConfig?.[key] || "").trim();
    return value && !/YOUR_|PASTE_/i.test(value);
  }) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ADMIN_EMAIL);

  function destinationAfterLogin() {
    const fallback = new URL("index.html", location.href).href;
    const raw = params.get("next");
    if (!raw) return fallback;
    try {
      const url = new URL(raw, location.href);
      const file = url.pathname.split("/").pop().toLowerCase();
      if (url.origin !== location.origin || !url.pathname.startsWith(rootPath)
          || !ROUTES.has(file) || file === "login.html") return fallback;
      return `${url.pathname}${url.search}${url.hash}`;
    } catch (_) {
      return fallback;
    }
  }

  function currentPageReturnUrl() {
    const url = `${location.pathname}${location.search}${location.hash}`;
    return new URL(url, location.origin).href;
  }

  function safeLoginUrl() {
    const url = new URL("login.html", location.href);
    url.searchParams.set("next", currentPageReturnUrl());
    return `${url.pathname}${url.search}`;
  }

  function showLogin(message = "") {
    if (loginLoading) loginLoading.hidden = true;
    if (loginPanel) loginPanel.hidden = false;
    if (loginStatus) {
      loginStatus.textContent = message;
      loginStatus.classList.toggle("is-error", Boolean(message));
    }
    document.documentElement.classList.remove("gns-auth-pending");
  }

  function showLoading(message = "Checking administrator access…") {
    if (LOGIN_PAGE) {
      if (loginLoading) {
        loginLoading.hidden = false;
        const label = loginLoading.querySelector("[data-loading-label]");
        if (label) label.textContent = message;
      }
      if (loginPanel) loginPanel.hidden = true;
    } else if (gate) {
      gate.innerHTML = `
        <section class="gns-access-card gns-access-loading" role="status" aria-live="polite">
          <span class="gns-access-logo">GNS</span>
          <span class="gns-access-spinner" aria-hidden="true"></span>
          <p data-loading-label>${escapeHtml(message)}</p>
          <div class="gns-access-progress"><span></span></div>
        </section>`;
    }
  }

  function showMaintenance() {
    forgetVerifiedAdminSession();
    if (!gate) return;
    gate.innerHTML = `
      <section class="gns-access-card" role="region" aria-labelledby="gns-maintenance-title">
        <span class="gns-access-logo">GNS</span>
        <span class="gns-access-icon" aria-hidden="true">↻</span>
        <p class="gns-access-eyebrow">TEMPORARY WEBSITE UPDATE</p>
        <h1 id="gns-maintenance-title">Website is temporarily unavailable due to a system update.</h1>
        <p class="gns-access-copy">Please check again later. Access is currently limited to the authorised site administrator.</p>
        <a class="gns-access-button" href="${escapeHtml(safeLoginUrl())}">Administrator login <span aria-hidden="true">↗</span></a>
      </section>`;
    document.documentElement.classList.remove("gns-auth-pending");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function authErrorMessage(error) {
    const code = String(error?.code || "");
    const messages = {
      "auth/unauthorized-domain": "Firebase setup needs gnscl.pages.dev under Authentication → Settings → Authorized domains.",
      "auth/unauthorized-continue-uri": "The website return address is not authorised. Add gnscl.pages.dev under Firebase Authentication → Settings → Authorized domains.",
      "auth/operation-not-allowed": "Google sign-in is not enabled. Enable Google under Firebase Authentication → Sign-in method.",
      "auth/network-request-failed": "The network connection failed. Check the internet connection and try again.",
      "auth/too-many-requests": "Too many sign-in attempts. Please wait a little and try again.",
      "auth/cancelled-popup-request": "Another Google sign-in window is already open. Close it and try again.",
      "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow pop-ups for gnscl.pages.dev and try again.",
      "auth/popup-closed-by-user": "The Google sign-in window was closed before sign-in finished. Please try again.",
      "auth/web-storage-unsupported": "This browser is blocking the storage required for sign-in. Enable site data/cookies for gnscl.pages.dev and try again.",
      "auth/operation-not-supported-in-this-environment": "This browser environment does not support Google sign-in pop-ups. Try a normal browser window rather than private/incognito mode."
    };
    return messages[code] || `Google sign-in failed (${code || "unknown error"}). Allow pop-ups and site data for gnscl.pages.dev, then try again.`;
  }

  function isAllowedAdmin(user) {
    return Boolean(user)
      && String(user.email || "").trim().toLowerCase() === ADMIN_EMAIL
      && user.emailVerified === true;
  }

  async function loadMainApp() {
    if (appStarted) return;
    appStarted = true;
    try {
      // Keep the access screen in place until the main module has initialised successfully.
      // This also prevents a blank page if an app import or Firebase initialisation fails.
      await import("./app.js?v=gns-admin-20261218-popup-1");
      gate?.remove();
      document.documentElement.classList.remove("gns-auth-pending", "gns-auth-quiet-check");
    } catch (error) {
      console.error("GNS Class Library could not start:", error);
      appStarted = false;
      if (gate) gate.innerHTML = `<section class="gns-access-card"><span class="gns-access-logo">GNS</span><h1>Website could not be loaded.</h1><p class="gns-access-copy">${escapeHtml(error?.message || "The main website could not be initialised.")}</p><a class="gns-access-button" href="${escapeHtml(location.href)}">Reload website ↻</a></section>`;
      document.documentElement.classList.remove("gns-auth-pending");
    }
  }

  async function processUser(user) {
    if (LOGIN_PAGE) {
      if (!user) {
        forgetVerifiedAdminSession();
        const message = denialMessage;
        denialMessage = "";
        showLogin(message);
        return;
      }
      if (isAllowedAdmin(user)) {
        rememberVerifiedAdminSession();
        location.replace(destinationAfterLogin());
        return;
      }
      forgetVerifiedAdminSession();
      denialMessage = "This Google account is not authorised to access this website.";
      await signOut(authInstance).catch((error) => console.warn("Rejected account sign-out:", error));
      return;
    }

    if (isAllowedAdmin(user)) {
      rememberVerifiedAdminSession();
      lastHandledUid = user.uid;
      await loadMainApp();
      return;
    }

    if (user) {
      forgetVerifiedAdminSession();
      lastHandledUid = null;
      showMaintenance();
      await signOut(authInstance).catch((error) => console.warn("Rejected account sign-out:", error));
      return;
    }

    forgetVerifiedAdminSession();
    lastHandledUid = null;
    showMaintenance();
  }

  function queueUser(user) {
    handling = handling.then(() => processUser(user)).catch((error) => {
      console.error("Administrator access check failed:", error);
      if (LOGIN_PAGE) showLogin(authErrorMessage(error));
      else showMaintenance();
    });
    return handling;
  }

  // Popup sign-in is intentional here. The site is hosted on Cloudflare Pages,
  // not Firebase Hosting; Firebase's redirect helper can be blocked by browsers
  // that partition third-party storage. Calling signInWithPopup immediately from
  // the click handler also preserves the browser's user-gesture permission.
  function beginGoogleLogin() {
    if (!authInstance || !firebaseReady) {
      showLogin("Firebase Authentication is not configured correctly. Contact the site administrator.");
      return;
    }
    if (!loginButton || loginButton.disabled) return;

    loginButton.disabled = true;
    loginButton.textContent = "Connecting to Google…";
    if (loginStatus) {
      loginStatus.textContent = "Sign in with the authorised Google account in the Google window.";
      loginStatus.classList.remove("is-error");
    }

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    // Persistence is set during startup. Open the popup before the first await
    // so browser popup blockers recognise this as a direct user action.
    signInWithPopup(authInstance, provider).catch((error) => {
      console.error("Google popup sign-in failed:", error);
      loginButton.disabled = false;
      loginButton.textContent = "Continue with Google";
      showLogin(authErrorMessage(error));
    });
  }

  loginButton?.addEventListener("click", beginGoogleLogin);

  if (!firebaseReady) {
    const message = "Firebase configuration is incomplete. Check firebase-config.js before deploying.";
    if (LOGIN_PAGE) showLogin(message);
    else showMaintenance();
    return;
  }

  try {
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    authInstance = getAuth(app);
    await setPersistence(authInstance, browserLocalPersistence);

    // Restore this browser's persisted Firebase session before showing the page.
    if (!authObserverStarted) {
      authObserverStarted = true;
      onAuthStateChanged(authInstance, (user) => {
        if (user?.uid && user.uid === lastHandledUid && appStarted) return;
        queueUser(user);
      }, (error) => {
        console.error("Firebase auth state could not be restored:", error);
        if (LOGIN_PAGE) showLogin(authErrorMessage(error));
        else showMaintenance();
      });
    }
  } catch (error) {
    console.error("Firebase administrator gate initialization failed:", error);
    if (LOGIN_PAGE) showLogin(authErrorMessage(error));
    else showMaintenance();
  }
})();
