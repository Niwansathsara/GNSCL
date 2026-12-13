import { initializeApp } from "https://www.gstatic.com/firebasejs/13.0.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  setPersistence,
  browserLocalPersistence
} from 'https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js';
import { getFirestore, collection, doc, getDoc, getDocFromServer, setDoc, deleteDoc, onSnapshot, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.0.0/firebase-firestore.js";
import { firebaseConfig, adminEmail } from "./firebase-config.js";

(() => {
  'use strict';

  // GNS Multi-page routes: every former popup/window now has its own HTML page.
  const routeFiles = {
    home: 'index.html', library: 'library.html', subjects: 'subjects.html', about: 'about.html',
    login: 'login.html', 'add-video': 'add-video.html', 'main-playlist': 'main-playlist.html',
    playlist: 'playlist.html', watch: 'watch.html', 'unlock-video': 'unlock-video.html'
  };
  const routeParams = new URLSearchParams(window.location.search);
  const routeFilename = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const routeFromFile = Object.keys(routeFiles).find((key) => routeFiles[key] === routeFilename) || 'home';
  const pageRoute = document.body.dataset.pageRoute || routeFromFile;
  const protectedRoutes = new Set(['library', 'subjects', 'main-playlist', 'playlist', 'watch', 'unlock-video', 'add-video']);
  let routeActionKey = '';

  function routeUrl(route, params = {}) {
    const filename = routeFiles[route] || routeFiles.home;
    const url = new URL(filename, window.location.href);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value) !== '') url.searchParams.set(key, String(value));
    });
    return `${url.pathname}${url.search}`;
  }

  function goToRoute(route, params = {}, replace = false) {
    const target = routeUrl(route, params);
    if (replace) window.location.replace(target);
    else window.location.assign(target);
  }

  function currentRelativeUrl() {
    return `${window.location.pathname}${window.location.search}`;
  }

  function rememberReturn(key, fallback = 'library.html') {
    try { sessionStorage.setItem(`gns-return-${key}`, currentRelativeUrl()); } catch (_) { /* Private browsing may block storage. */ }
    return fallback;
  }

  function returnToSaved(key, fallbackRoute = 'library') {
    let target = '';
    try { target = sessionStorage.getItem(`gns-return-${key}`) || ''; sessionStorage.removeItem(`gns-return-${key}`); } catch (_) { /* Use fallback. */ }
    const allowed = new Set(Object.values(routeFiles));
    if (target) {
      try {
        const url = new URL(target, window.location.href);
        const basePath = new URL('.', window.location.href).pathname;
        if (url.origin === window.location.origin && url.pathname.startsWith(basePath) && allowed.has(url.pathname.split('/').pop())) {
          window.location.assign(`${url.pathname}${url.search}`);
          return;
        }
      } catch (_) { /* Use fallback. */ }
    }
    goToRoute(fallbackRoute);
  }

  function safeLoginDestination() {
    const fallback = routeUrl('library');
    const raw = routeParams.get('next') || '';
    if (!raw) return fallback;
    try {
      const url = new URL(raw, window.location.href);
      const basePath = new URL('.', window.location.href).pathname;
      const allowed = new Set(Object.values(routeFiles));
      const file = url.pathname.split('/').pop();
      if (url.origin !== window.location.origin || !url.pathname.startsWith(basePath) || !allowed.has(file) || file === 'login.html') return fallback;
      return `${url.pathname}${url.search}`;
    } catch (_) { return fallback; }
  }

  function sendToLogin(nextUrl = currentRelativeUrl()) {
    const params = { next: nextUrl };
    goToRoute('login', params, true);
  }

  const requiredConfigKeys = ['apiKey', 'authDomain', 'projectId', 'appId'];
  const firebaseConfigured = requiredConfigKeys.every((key) => {
    const value = String(firebaseConfig?.[key] || '').trim();
    return value && !/PASTE_|YOUR_PROJECT_ID|YOUR_/i.test(value);
  }) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(adminEmail || '').trim())
    && !/YOUR_GOOGLE_EMAIL/i.test(String(adminEmail || ''));
  const normalizedAdminEmail = String(adminEmail || '').trim().toLowerCase();
  let firebaseApp = null;
  let auth = null;
  let db = null;
  let authPersistencePromise = Promise.resolve();
  if (firebaseConfigured) {
    firebaseApp = initializeApp(firebaseConfig);
    auth = getAuth(firebaseApp);
    // Explicitly persist sign-in across every HTML route and browser refresh.
    authPersistencePromise = setPersistence(auth, browserLocalPersistence).catch((error) => {
      console.warn('Browser local auth persistence could not be set; keeping Firebase default persistence.', error);
    });
    db = getFirestore(firebaseApp);
  }

  const VIDEO_STORAGE = 'gns-class-library-local-v1';
  const SAVED_STORAGE = 'gns-class-library-saved-v1';
  const SHARED_VIDEO_CACHE_PREFIX = 'gns-shared-video-cache-v1:';
  const SHARED_VIDEO_CACHE_ACTIVE_UID = 'gns-shared-video-cache-active-uid';
  const SHARED_VIDEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  const SUBJECT_ORDER = ['Physics', 'Chemistry', 'Biology', 'Combined Maths', 'ICT', 'English', 'Other'];
  const SUBJECT_ART = {
    'Physics': { cls: 'thumb-physics', symbol: '∑' },
    'Chemistry': { cls: 'thumb-chemistry', symbol: '⚗' },
    'Biology': { cls: 'thumb-biology', symbol: '⌬' },
    'Combined Maths': { cls: 'thumb-maths', symbol: '∫' },
    'ICT': { cls: 'thumb-other', symbol: '</>' },
    'English': { cls: 'thumb-other', symbol: 'Aa' },
    'Other': { cls: 'thumb-other', symbol: '✦' }
  };

  const els = {
    videoGrid: document.getElementById('videoGrid'),
    emptyState: document.getElementById('emptyState'),
    search: document.getElementById('searchInput'),
    sort: document.getElementById('sortSelect'),
    filters: document.getElementById('subjectFilters'),
    resultsLabel: document.getElementById('resultsLabel'),
    clearFilters: document.getElementById('clearFilters'),
    favoritesToggle: document.getElementById('favoritesToggle'),
    allCount: document.getElementById('allCount'),
    statVideos: document.getElementById('statVideos'),
    statSubjects: document.getElementById('statSubjects'),
    statSaved: document.getElementById('statSaved'),
    statOnline: document.getElementById('statOnline'),
    statRegistered: document.getElementById('statRegistered'),
    memberStatsNoteText: document.getElementById('memberStatsNoteText'),
    addModal: document.getElementById('addModal'),
    addForm: document.getElementById('addVideoForm'),
    formError: document.getElementById('formError'),
    playerModal: document.getElementById('playerModal'),
    videoFrame: document.getElementById('videoFrame'),
    videoPasswordModal: document.getElementById('videoPasswordModal'),
    videoPasswordForm: document.getElementById('videoPasswordForm'),
    videoUnlockPassword: document.getElementById('videoUnlockPassword'),
    videoPasswordError: document.getElementById('videoPasswordError'),
    videoPasswordVideoTitle: document.getElementById('videoPasswordVideoTitle'),
    toast: document.getElementById('toast'),
    toastText: document.getElementById('toastText'),
    importFile: document.getElementById('importFile'),
    catalogCoverInput: document.getElementById('catalogCoverInput'),
    userAuthBtn: document.getElementById('userAuthBtn'),
    userAccountWrap: document.getElementById('userAccountWrap'),
    userAccountBtn: document.getElementById('userAccountBtn'),
    userAccountAvatar: document.getElementById('userAccountAvatar'),
    userAccountDropdown: document.getElementById('userAccountDropdown'),
    userAccountEmail: document.getElementById('userAccountEmail'),
    userSignOutBtn: document.getElementById('userSignOutBtn')
  };

  let sharedVideos = [];
  let currentUser = null;
  let isAdmin = false;
  let resolveInitialAuthState;
  let initialAuthStateReady = false;
  const initialAuthState = new Promise((resolve) => { resolveInitialAuthState = resolve; });
  const catalogCoverCache = new Map();
  const catalogCoverRequests = new Map();
  // Keep a small set of recent compressed photos between HTML page loads.
  try {
    const savedCatalogCovers = JSON.parse(sessionStorage.getItem('gns-catalog-cover-cache-v1') || '{}');
    Object.entries(savedCatalogCovers).slice(-18).forEach(([key, value]) => {
      if (/^(playlist|main)--/.test(key) && typeof value === 'string' && value.startsWith('data:image/jpeg;base64,') && value.length <= 65000) {
        catalogCoverCache.set(key, value);
      }
    });
  } catch (_) { /* Optional page-to-page cover cache. */ }
  let selectedCatalogCoverKey = null;
  let firestoreUnsubscribe = null;
  let publicLibraryStatsUnsubscribe = null;
  let publicLibraryStats = null;
  let hasLoadedSharedVideos = false;
  // Do not show a "not found" message until the first video source has settled.
  // Playlist pages are populated asynchronously by Firestore (or videos.json).
  let hasResolvedVideoSource = false;
  // A session cache can render instantly, but only a server-confirmed snapshot
  // may conclusively decide that a requested playlist does not exist.
  let hasConfirmedVideoSource = false;
  let videoSourceLoadError = false;
  // Playlist routes render cached lessons immediately, otherwise a silent skeleton.
  let registeredUsersUnsubscribe = null;
  let presenceUnsubscribe = null;
  let presenceHeartbeatTimer = null;
  let presenceRefreshTimer = null;
  let memberStatsUid = null;
  let registeredAccountsCount = null;
  let presenceRecords = [];
  const PRESENCE_ACTIVE_WINDOW_MS = 90 * 1000;
  let localVideos = readJSON(VIDEO_STORAGE, []);
  if (!Array.isArray(localVideos)) localVideos = [];
  let saved = new Set(readJSON(SAVED_STORAGE, []));
  const openPlaylists = new Set();
  let activePlaylistKey = routeParams.get('playlist') || null;
  let activeMainCategoryKey = routeParams.get('category') || null;
  let activeSubjectModal = null;
  let selectedSubject = routeParams.get('subject') || 'all';
  let onlySaved = false;
  let toastTimer;
  let lastFocus = null;
  let pendingPasswordVideo = null;
  let currentPage = pageRoute === 'about' ? 'about' : (pageRoute === 'home' ? 'home' : 'library');
  let activeNavTarget = pageRoute === 'subjects' ? 'subjects' : currentPage;
  let pendingPageAfterAuth = null;
  let pendingSubjectAfterAuth = null;
  let pendingFromInitialHash = false;
  let userInitiatedAuthInProgress = false;
  let pageBeforeAuthModal = 'home';

  function readJSON(key, fallback) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key));
      return parsed === null ? fallback : parsed;
    } catch (_) { return fallback; }
  }

  function storeLocalVideos() {
    try { localStorage.setItem(VIDEO_STORAGE, JSON.stringify(localVideos)); }
    catch (_) { notify('Browser storage is full. Export your library to keep a copy.'); }
  }

  function storeSaved() {
    try { localStorage.setItem(SAVED_STORAGE, JSON.stringify([...saved])); } catch (_) { /* Optional preference. */ }
  }

  function getAllVideos() {
    const source = firebaseConfigured ? sharedVideos : [...sharedVideos, ...localVideos];
    const ids = new Set();
    return source.filter((video) => {
      if (!video || !video.id || ids.has(video.id)) return false;
      ids.add(video.id);
      return true;
    }).map((video) => ({ ...video, isLocal: !firebaseConfigured && localVideos.some((local) => local.id === video.id) }));
  }

  function sharedVideoCacheKey(uid) {
    return `${SHARED_VIDEO_CACHE_PREFIX}${uid}`;
  }

  function readSharedVideoCache(uid) {
    if (!uid) return false;
    try {
      const raw = sessionStorage.getItem(sharedVideoCacheKey(uid));
      if (!raw) return false;
      const cached = JSON.parse(raw);
      if (!cached || !Array.isArray(cached.videos) || !Number.isFinite(cached.savedAt)) return false;
      if (Date.now() - cached.savedAt > SHARED_VIDEO_CACHE_TTL_MS) {
        sessionStorage.removeItem(sharedVideoCacheKey(uid));
        return false;
      }
      if (cached.videos.length === 0 && cached.serverConfirmed !== true) return false;
      sharedVideos = cached.videos.map(normalizeVideo).filter(Boolean);
      hasLoadedSharedVideos = true;
      hasResolvedVideoSource = true;
      // An empty cached catalogue must never show the final empty-state message.
      // Wait for this page's live Firestore server snapshot to confirm that it is really empty.
      hasConfirmedVideoSource = cached.serverConfirmed === true && cached.videos.length > 0;
      videoSourceLoadError = false;
      sessionStorage.setItem(SHARED_VIDEO_CACHE_ACTIVE_UID, uid);
      return true;
    } catch (_) {
      return false;
    }
  }

  function writeSharedVideoCache(uid, videos) {
    if (!uid || !Array.isArray(videos)) return;
    try {
      sessionStorage.setItem(sharedVideoCacheKey(uid), JSON.stringify({
        savedAt: Date.now(),
        serverConfirmed: hasConfirmedVideoSource,
        videos
      }));
      sessionStorage.setItem(SHARED_VIDEO_CACHE_ACTIVE_UID, uid);
    } catch (_) {
      // Caching is an optional speed improvement; the live Firestore listener remains authoritative.
    }
  }

  function clearSharedVideoCache(uid) {
    if (!uid) return;
    try {
      sessionStorage.removeItem(sharedVideoCacheKey(uid));
      if (sessionStorage.getItem(SHARED_VIDEO_CACHE_ACTIVE_UID) === uid) {
        sessionStorage.removeItem(SHARED_VIDEO_CACHE_ACTIVE_UID);
      }
    } catch (_) { /* Session storage may be unavailable in private browsing. */ }
  }

  async function loadSharedVideos() {
    // Before Firebase is configured, keep public videos.json compatibility for an existing static site.
    // In the secured version, Firestore is the shared source of truth.
    if (firebaseConfigured) return;
    try {
      const response = await fetch(`videos.json?v=${Date.now()}`, { cache: 'no-store' });
      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) sharedVideos = data.map(normalizeVideo).filter(Boolean);
      }
    } catch (_) { /* Expected when opened straight from the file system. */ }
    hasResolvedVideoSource = true;
    hasConfirmedVideoSource = true;
    render();
  }

  function startPublicLibraryStatsListener() {
    if (!db || publicLibraryStatsUnsubscribe) return;
    // Only this aggregate document is publicly readable; it contains counts, not video records or emails.
    publicLibraryStatsUnsubscribe = onSnapshot(doc(db, 'publicStats', 'library'), (snapshot) => {
      publicLibraryStats = snapshot.exists() ? snapshot.data() : null;
      render();
    }, (error) => {
      console.error('Public library summary could not load:', error);
      publicLibraryStats = null;
      render();
    });
  }

  async function publishPublicLibraryStats(videos = sharedVideos) {
    if (!db || !isAdmin) return;
    const subjects = new Set(
      videos.map((video) => String(video.subject || 'Other').trim()).filter(Boolean)
    );
    try {
      // Publish counts only. Never place titles, URLs, account IDs, or email addresses in this public document.
      await setDoc(doc(db, 'publicStats', 'library'), {
        videoCount: videos.length,
        subjectCount: subjects.size,
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      console.error('Could not update public library counters:', error);
    }
  }

  function startFirestoreListener() {
    if (!db || !currentUser) return;
    if (firestoreUnsubscribe) {
      if (isAdmin && hasLoadedSharedVideos) {
        publishPublicLibraryStats(sharedVideos);
      }
      return;
    }

    const cacheUserId = currentUser.uid;
    const hadSessionCache = readSharedVideoCache(cacheUserId);
    if (hadSessionCache) render();

    firestoreUnsubscribe = onSnapshot(collection(db, 'videos'), { includeMetadataChanges: true }, (snapshot) => {
      // Ignore optimistic local snapshots until the server acknowledges every write.
      if (snapshot.metadata?.hasPendingWrites) return;
      // A brand-new page can receive an empty in-memory cache snapshot before
      // Firestore reaches the server. Keep the tab's warm catalogue until the
      // authoritative server snapshot arrives, avoiding a false empty/404 flash.
      if (snapshot.metadata?.fromCache && snapshot.empty) return;

      sharedVideos = snapshot.docs.map((item) => normalizeVideo({ ...item.data(), id: item.id })).filter(Boolean);
      hasLoadedSharedVideos = true;
      hasResolvedVideoSource = true;
      if (!snapshot.metadata?.fromCache) hasConfirmedVideoSource = true;
      videoSourceLoadError = false;
      writeSharedVideoCache(cacheUserId, sharedVideos);
      render();
      // An authorised Admin's first load also seeds the public summary with the existing real counts.
      if (isAdmin && !snapshot.metadata?.fromCache) publishPublicLibraryStats(sharedVideos);
    }, (error) => {
      console.error('Firestore read failed:', error);
      hasResolvedVideoSource = true;
      hasConfirmedVideoSource = true;
      videoSourceLoadError = !hasLoadedSharedVideos;
      render();
      if (!hasLoadedSharedVideos) {
        notify('Could not load the shared library. Check Firebase Firestore rules and setup.');
      } else {
        notify('Showing recently loaded lessons. The library could not refresh just now.');
      }
    });
  }

  function stopFirestoreListener() {
    if (firestoreUnsubscribe) {
      firestoreUnsubscribe();
      firestoreUnsubscribe = null;
    }
    sharedVideos = [];
    hasLoadedSharedVideos = false;
    hasResolvedVideoSource = false;
    hasConfirmedVideoSource = false;
    videoSourceLoadError = false;
  }

  function updateMemberStats() {
    if (!els.statOnline || !els.statRegistered || !els.memberStatsNoteText) return;

    // The member-count panel and its underlying records are admin-only.
    if (!currentUser || !isAdmin || !db) {
      els.statOnline.textContent = '—';
      els.statRegistered.textContent = '—';
      els.memberStatsNoteText.textContent = 'Member counts are available to the site administrator only.';
      return;
    }

    const cutoff = Date.now() - PRESENCE_ACTIVE_WINDOW_MS;
    const activeUserIds = new Set();
    presenceRecords.forEach((record) => {
      const lastSeenMillis = record.lastSeen && typeof record.lastSeen.toMillis === 'function'
        ? record.lastSeen.toMillis()
        : 0;
      if (lastSeenMillis >= cutoff) activeUserIds.add(record.uid);
    });

    els.statOnline.textContent = String(activeUserIds.size);
    els.statRegistered.textContent = registeredAccountsCount === null
      ? '…'
      : String(registeredAccountsCount);
    els.memberStatsNoteText.textContent = 'Live count updates while signed-in members use the website.';
  }

  async function writePresenceHeartbeat(userId) {
    if (!db || !userId || !currentUser || currentUser.uid !== userId) return;
    if (document.visibilityState !== 'visible') return;
    await setDoc(doc(db, 'sitePresence', userId), {
      lastSeen: serverTimestamp()
    }, { merge: true });
  }

  function startAdminMemberCountListeners(user) {
    if (!isAdmin || !db || !user || !currentUser || currentUser.uid !== user.uid) return;

    if (!registeredUsersUnsubscribe) {
      registeredUsersUnsubscribe = onSnapshot(collection(db, 'libraryUsers'), (snapshot) => {
        registeredAccountsCount = snapshot.size;
        updateMemberStats();
      }, (error) => {
        console.error('Registered-account counter failed:', error);
        els.memberStatsNoteText.textContent = 'Registered count unavailable. Check Firestore Rules.';
      });
    }

    if (!presenceUnsubscribe) {
      presenceUnsubscribe = onSnapshot(collection(db, 'sitePresence'), (snapshot) => {
        presenceRecords = snapshot.docs.map((item) => ({
          uid: item.id,
          lastSeen: item.data().lastSeen || null
        }));
        updateMemberStats();
      }, (error) => {
        console.error('Online-presence counter failed:', error);
        els.memberStatsNoteText.textContent = 'Live count unavailable. Check Firestore Rules.';
      });
    }

    if (!presenceRefreshTimer) {
      // Recalculate locally so inactive sessions expire even if no Firestore document changes.
      presenceRefreshTimer = setInterval(updateMemberStats, 10000);
    }
  }

  function stopMemberStats() {
    if (registeredUsersUnsubscribe) {
      registeredUsersUnsubscribe();
      registeredUsersUnsubscribe = null;
    }
    if (presenceUnsubscribe) {
      presenceUnsubscribe();
      presenceUnsubscribe = null;
    }
    if (presenceHeartbeatTimer) {
      clearInterval(presenceHeartbeatTimer);
      presenceHeartbeatTimer = null;
    }
    if (presenceRefreshTimer) {
      clearInterval(presenceRefreshTimer);
      presenceRefreshTimer = null;
    }
    memberStatsUid = null;
    registeredAccountsCount = null;
    presenceRecords = [];
    updateMemberStats();
  }

  async function startMemberStats(user) {
    if (!db || !user) return;

    if (memberStatsUid === user.uid) {
      writePresenceHeartbeat(user.uid).catch((error) => {
        console.warn('Could not refresh online presence:', error);
      });
      // The same account may become verified/admin after an auth token refresh.
      if (isAdmin && pageRoute === 'home') startAdminMemberCountListeners(user);
      return;
    }

    stopMemberStats();
    memberStatsUid = user.uid;
    registeredAccountsCount = null;
    updateMemberStats();

    try {
      // Store only the Firebase UID as the document ID and a timestamp. No email is copied into Firestore.
      // A user can write only their own UID document; only Admin can list/read the collection.
      // Merge avoids adding duplicate records and the collection size counts unique accounts.
      await setDoc(doc(db, 'libraryUsers', user.uid), {
        createdAt: serverTimestamp()
      }, { merge: true });
      await writePresenceHeartbeat(user.uid);
    } catch (error) {
      console.error('Could not initialise member counters:', error);
      if (isAdmin) {
        els.memberStatsNoteText.textContent = 'Member counts could not load. Check Firestore Rules and try again.';
      }
    }

    if (memberStatsUid !== user.uid || !currentUser || currentUser.uid !== user.uid) return;

    // Every signed-in account contributes a UID-only presence heartbeat. Only Admin subscribes to all records.
    if (isAdmin && pageRoute === 'home') startAdminMemberCountListeners(user);

    presenceHeartbeatTimer = setInterval(() => {
      if (currentUser && currentUser.uid === user.uid && document.visibilityState === 'visible') {
        writePresenceHeartbeat(user.uid).catch((error) => {
          console.warn('Could not refresh online presence:', error);
        });
      }
    }, 30000);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentUser) {
      writePresenceHeartbeat(currentUser.uid).catch((error) => {
        console.warn('Could not refresh online presence:', error);
      });
    }
    updateMemberStats();
  });

  function applyAdminControls() {
    document.querySelectorAll('[data-admin-only]').forEach((element) => {
      element.classList.toggle('hidden', !isAdmin);
    });

    const signedIn = Boolean(currentUser);
    els.userAuthBtn.classList.toggle('hidden', signedIn);
    els.userAccountWrap.classList.toggle('hidden', !signedIn);

    if (signedIn) {
      const email = String(currentUser.email || 'Signed-in user');
      const display = String(currentUser.displayName || email.split('@')[0] || 'Account');
      els.userAccountEmail.textContent = email;
      els.userAccountAvatar.textContent = Array.from(display.trim())[0]?.toUpperCase() || 'U';
      els.userAccountBtn.title = `Signed in as ${email}`;
      els.userAccountBtn.setAttribute('aria-label', `Account menu for ${email}`);
    }

    document.body.classList.toggle('is-admin', isAdmin);
  }

  async function initializeAdminAccess() {
    applyAdminControls();

    if (!firebaseConfigured || !auth) {
      if (!initialAuthStateReady) {
        initialAuthStateReady = true;
        resolveInitialAuthState(null);
      }
      loadSharedVideos();
      if (pageRoute === 'login') {
        userAuthModal?.classList.remove('hidden');
        setUserAuthMessage('The site owner needs to finish Firebase Authentication setup before accounts can sign in.');
      } else if (protectedRoutes.has(pageRoute)) {
        notify('Library access needs Firebase Authentication. Please contact the site owner.');
        if (pageRoute !== 'home') goToRoute('home', {}, true);
      }
      return;
    }

    // Wait until Firebase has restored the locally persisted user before any route guard runs.
    await authPersistencePromise;

    // Only Home needs the public aggregate; avoid an unnecessary listener on every route.
    if (pageRoute === 'home') startPublicLibraryStatsListener();

    onAuthStateChanged(auth, (user) => {
      const previousUser = currentUser;
      const previousAdmin = isAdmin;
      const wasSignedIn = Boolean(previousUser);
      if (previousUser && (!user || previousUser.uid !== user.uid)) clearSharedVideoCache(previousUser.uid);
      if (user) {
        try {
          const cachedUid = sessionStorage.getItem(SHARED_VIDEO_CACHE_ACTIVE_UID);
          if (cachedUid && cachedUid !== user.uid) clearSharedVideoCache(cachedUid);
        } catch (_) { /* Session storage may be unavailable. */ }
      }
      if (!user) {
        try {
          const cachedUid = sessionStorage.getItem(SHARED_VIDEO_CACHE_ACTIVE_UID);
          if (cachedUid) clearSharedVideoCache(cachedUid);
        } catch (_) { /* Session storage may be unavailable. */ }
      }
      currentUser = user || null;
      isAdmin = Boolean(user)
        && String(user.email || '').trim().toLowerCase() === normalizedAdminEmail
        && user.emailVerified === true;
      if (previousAdmin && !isAdmin) {
        els.videoFrame.src = '';
        els.playerModal.classList.add('hidden');
        document.body.style.removeProperty('overflow');
        const outboundVideoLink = document.getElementById('openYoutubeLink');
        outboundVideoLink?.removeAttribute('href');
        outboundVideoLink?.classList.add('hidden');
      }

      applyAdminControls();
      if (!initialAuthStateReady) {
        initialAuthStateReady = true;
        resolveInitialAuthState(currentUser);
      }

      if (currentUser) {
        // Only lesson routes need the full collection; the verified admin Home view also
        // reads it to keep the public aggregate counters seeded and up to date.
        const needsLessonData = ['library', 'subjects', 'main-playlist', 'playlist', 'watch', 'unlock-video'].includes(pageRoute);
        if (needsLessonData || (pageRoute === 'home' && isAdmin)) startFirestoreListener();
        startMemberStats(currentUser);
        if (pageRoute === 'login') {
          goToLoginDestinationIfReady();
        }
        if (pendingPageAfterAuth) {
          const requestedPage = pendingPageAfterAuth;
          pendingPageAfterAuth = null;
          if (pendingFromInitialHash) {
            pendingFromInitialHash = false;
            showPage(requestedPage, { push: false, scroll: true });
          } else if (userInitiatedAuthInProgress) {
            // A new sign-in/register just completed: stay on Home until Explore is clicked again.
            userInitiatedAuthInProgress = false;
          } else {
            // The visitor was already signed in when they clicked Explore; honour that click.
            if (pendingSubjectAfterAuth) {
              selectedSubject = pendingSubjectAfterAuth;
              pendingSubjectAfterAuth = null;
            }
            userAuthModal?.classList.add('hidden');
            document.body.style.overflow = '';
            showPage(requestedPage, { push: true, scroll: true });
          }
        }
      } else {
        stopFirestoreListener();
        stopMemberStats();
        if (protectedRoutes.has(pageRoute) && pageRoute !== 'login') {
          // A direct signed-out visit needs login; an intentional sign-out returns straight Home.
          if (wasSignedIn) goToRoute('home', {}, true);
          else sendToLogin(currentRelativeUrl());
          return;
        }
        if (pageRoute === 'login') {
          userAuthModal?.classList.remove('hidden');
          setUserAuthMode(routeParams.get('mode') === 'register' ? 'register' : 'login');
        }
        if (currentPage === 'library' && pageRoute !== 'login') {
          showPage('home', { push: true, scroll: true });
        }
        if (pendingPageAfterAuth) {
          pendingFromInitialHash = false;
          openUserAuthModal('login', pendingPageAfterAuth, true);
        }
      }

      render();
    });
  }

  function normalizeVideo(input) {  
  if (!input || typeof input !== 'object') return null;

  const title = String(input.title || '').trim().slice(0, 100);

  const subject = String(input.subject || 'Other')
    .trim().slice(0, 40) || 'Other';
    
  const rawMainPlaylist = String(input.mainPlaylist || 'General')
  .trim()
  .replace(/\s+/g, ' ')
  .slice(0, 80) || 'General';

const mainPlaylist = (() => {
  const key = rawMainPlaylist.toLowerCase();
  if (key === 'season paper discussion 2027' || key === 'amila sir(ch) paper discussion 2027' || key === 'amila sir (ch) paper discussion 2027') {
    return 'Amila Sir Paper Discussion 2027';
  }
  if (key === 'home work discussion' || key === 'anuradha sir home work discussion') {
    return 'Anuradha sir Home Work Discussion 2027';
  }
  return rawMainPlaylist;
})();

  const playlist = String(input.playlist || 'General videos')
    .trim().slice(0, 80) || 'General videos';

  const url = String(input.url || '').trim();
  const passwordSalt = String(input.passwordSalt || '').trim().toLowerCase();
  const passwordHash = String(input.passwordHash || '').trim().toLowerCase();
  const hasValidPasswordLock = /^[a-f0-9]{32}$/.test(passwordSalt)
    && /^[a-f0-9]{64}$/.test(passwordHash);

  if (!title || !isValidYouTubeUrl(url)) return null;

  return {
    id: String(input.id || makeId()),
    title,
    subject,
    mainPlaylist,
    playlist,
    teacher: String(input.teacher || '').trim().slice(0, 80),
    url,
    description: String(input.description || '').trim().slice(0, 180),
    createdAt: Number(input.createdAt) || Date.now(),
    ...(hasValidPasswordLock ? { passwordSalt, passwordHash } : {})
  };
}

  function makeId() {
    return `gns-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function createVideoPasswordSalt() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  async function hashVideoPassword(password, saltHex) {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2',
      salt: new TextEncoder().encode(saltHex),
      iterations: 120000,
      hash: 'SHA-256'
    }, keyMaterial, 256);
    return Array.from(new Uint8Array(bits))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  function passwordHashesMatch(actual, expected) {
    if (typeof actual !== 'string' || typeof expected !== 'string' || actual.length !== expected.length) return false;
    let difference = 0;
    for (let i = 0; i < actual.length; i += 1) {
      difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    }
    return difference === 0;
  }


  function hasVideoPasswordLock(video) {
    return /^[a-f0-9]{32}$/i.test(String(video?.passwordSalt || ''))
      && /^[a-f0-9]{64}$/i.test(String(video?.passwordHash || ''));
  }

  function isVideoUnlocked(video) {
    try { return sessionStorage.getItem(`gns-video-unlocked:${video?.id || ''}`) === 'yes'; }
    catch (_) { return false; }
  }

  function getYoutubeId(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
      if (host === 'youtu.be') return parsed.pathname.split('/').filter(Boolean)[0] || '';
      if (!['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) return '';
      if (parsed.pathname === '/watch') return parsed.searchParams.get('v') || '';
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(segments[0])) return segments[1] || '';
      return '';
    } catch (_) { return ''; }
  }

  function isValidYouTubeUrl(url) {
    const id = getYoutubeId(url);
    return /^[A-Za-z0-9_-]{11}$/.test(id);
  }

  function safeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  }

  function getArt(subject) { return SUBJECT_ART[subject] || SUBJECT_ART.Other; }

  function thumbnailMarkup(video, prioritize = false, sharedPlaylistCoverKey = '') {
    const videoId = getYoutubeId(video.url);
    const art = getArt(video.subject);
    const locked = hasVideoPasswordLock(video);
    const blurredClass = locked ? ' video-password-locked-media' : '';
    const lockOverlay = locked ? `
      <span class="video-password-lock-overlay" aria-hidden="true">
        <span class="video-password-lock-icon">🔒</span>
        <span class="video-password-lock-label">PASSWORD LOCKED</span>
      </span>
    ` : '';

    if (videoId) {
      const loading = prioritize ? 'eager' : 'lazy';
      const priority = prioritize ? 'high' : 'low';
      const sharedCover = sharedPlaylistCoverKey ? catalogCoverImageMarkup(sharedPlaylistCoverKey) : '';
      const youtubeThumb = `<img class="youtube-thumbnail ${locked ? 'video-password-locked-media' : ''}" loading="${loading}" decoding="async" fetchpriority="${priority}" width="320" height="180" src="https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg" alt="" onerror="this.classList.add('hidden');this.nextElementSibling?.classList.remove('hidden')" />`;
      return `${sharedCover}${youtubeThumb}<div class="thumb-subject-art ${art.cls} fallback-art hidden${blurredClass}"><span class="thumb-equation">${safeText(art.symbol)}</span></div>${lockOverlay}`;
    }
    return `<div class="thumb-subject-art ${art.cls}${blurredClass}"><span class="thumb-equation">${safeText(art.symbol)}</span></div>${lockOverlay}`;
  }

  function canvasBlob(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not compress this photo.')), 'image/jpeg', quality);
    });
  }

  async function compressPlaylistPhoto(file) {
    if (!(file instanceof File) || !file.size) return '';
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('Choose a photo smaller than 15 MB. It will be compressed automatically.');
    }

    // Decode once, then try a few predictable JPEG sizes/qualities. The previous
    // compressor stopped after ten attempts and could never go below 320x180,
    // so detailed phone photos often failed before they were uploaded.
    let bitmap = null;
    let sourceImage = null;
    let sourceWidth = 0;
    let sourceHeight = 0;
    try {
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
      } else {
        sourceImage = await new Promise((resolve, reject) => {
          const objectUrl = URL.createObjectURL(file);
          const image = new Image();
          image.onload = () => { URL.revokeObjectURL(objectUrl); resolve(image); };
          image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('decode')); };
          image.src = objectUrl;
        });
        sourceWidth = sourceImage.naturalWidth;
        sourceHeight = sourceImage.naturalHeight;
      }
    } catch (_) {
      throw new Error('This photo format could not be opened by this browser. Please choose a JPG, PNG or WEBP photo.');
    }

    if (!sourceWidth || !sourceHeight) {
      bitmap?.close?.();
      throw new Error('The selected photo has invalid dimensions. Please choose another photo.');
    }

    const contextCanvas = document.createElement('canvas');
    const context = contextCanvas.getContext('2d', { alpha: false });
    if (!context) {
      bitmap?.close?.();
      throw new Error('Photo processing is not available in this browser.');
    }

    const maxDimensions = [720, 640, 560, 480, 400, 340, 280, 220, 180];
    const qualityLevels = [0.72, 0.56, 0.42];
    const maxBlobBytes = 46 * 1024;
    let blob = null;

    try {
      compressionAttempts:
      for (const maxDimension of maxDimensions) {
        // Scale width and height together to preserve the original aspect ratio.
        const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        contextCanvas.width = width;
        contextCanvas.height = height;
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(bitmap || sourceImage, 0, 0, width, height);

        for (const quality of qualityLevels) {
          blob = await canvasBlob(contextCanvas, quality);
          if (blob && blob.size <= maxBlobBytes) break compressionAttempts;
        }
      }
    } finally {
      bitmap?.close?.();
    }

    if (!blob || blob.size > maxBlobBytes) {
      const error = new Error('This image could not be reduced enough for the small photo upload limit. Try a smaller or cropped JPG photo.');
      error.code = 'photo/compression-failed';
      throw error;
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('The compressed photo could not be prepared.'));
      reader.readAsDataURL(blob);
    });
    // Keep the base64 data URL comfortably below the Firestore rule's string
    // size ceiling (70,000 characters) and the document-size limit.
    if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > 65000) {
      const error = new Error('The compressed photo is still too large to upload. Please choose a smaller or cropped photo.');
      error.code = 'photo/compression-failed';
      throw error;
    }
    return dataUrl;
  }

  function renderVideoCard(video, index, sharedPlaylistCoverKey = '') {
    const teacher = video.teacher || 'Class resource';
    const teacherInitial = teacher.trim().charAt(0).toUpperCase() || 'G';
    const isSaved = saved.has(video.id);
    const subject = video.subject || 'Other';
    const description = video.description || 'A class video to revisit whenever you are ready to study.';
    const dateLabel = formatDate(video.createdAt);
    const sourceBadge = video.isLocal ? '<span class="local-tag">LOCAL DRAFT</span>' : '';
    const localDelete = isAdmin ? `<div class="card-admin-actions"><button class="delete-local" data-delete="${safeText(video.id)}" type="button">Remove video</button></div>` : '';
    return `<article class="video-card" style="animation-delay:${Math.min(index * 45, 240)}ms">
      <div class="video-thumbnail${hasVideoPasswordLock(video) ? ' has-video-password-lock' : ''}" data-play="${safeText(video.id)}" aria-label="Play ${safeText(video.title)}">
        ${thumbnailMarkup(video, index < 2, sharedPlaylistCoverKey)}
        <span class="thumb-overlay"><span class="thumb-play">▶</span></span>
        <span class="video-top-badges"><span class="category-badge">${safeText(subject.toUpperCase())}</span><button class="bookmark-button ${isSaved ? 'saved' : ''}" data-save="${safeText(video.id)}" type="button" aria-label="${isSaved ? 'Remove saved video' : 'Save video'}" aria-pressed="${isSaved}">${isSaved ? '♥' : '♡'}</button></span>
        ${sourceBadge}
      </div>
      <div class="video-card-body">
        <div class="card-meta"><span>${safeText(dateLabel)}</span><span class="meta-dot"></span><span>YOUTUBE</span></div>
        <h3 class="video-title">${safeText(video.title)}</h3>
        <p class="video-description">${safeText(description)}</p>
        <div class="card-bottom"><div class="teacher-info"><span class="teacher-avatar">${safeText(teacherInitial)}</span><span class="teacher-name" title="${safeText(teacher)}">${safeText(teacher)}</span></div><button class="card-play-link" data-play="${safeText(video.id)}" type="button">Watch lesson <span>↗</span></button></div>
        ${localDelete}
      </div>
    </article>`;
  }

  function formatDate(value) {
    const date = new Date(Number(value) || Date.now());
    if (Number.isNaN(date.getTime())) return 'Just added';
    return new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  function currentFilteredVideos() {
    const all = getAllVideos();
    const query = els.search.value.trim().toLocaleLowerCase();
    const showingLockedOnly = selectedSubject === 'locked';

    let list = all.filter((video) => {
      const locked = hasVideoPasswordLock(video);
      const text = [video.title, video.subject, video.teacher, video.description, video.playlist, video.mainPlaylist]
        .join(' ')
        .toLocaleLowerCase();
      const lockMatch = showingLockedOnly ? locked : !locked;
      const subjectMatch = showingLockedOnly || selectedSubject === 'all' || video.subject === selectedSubject;
      return lockMatch && subjectMatch && (!query || text.includes(query)) && (!onlySaved || saved.has(video.id));
    });

    if (els.sort.value === 'oldest') list.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    else if (els.sort.value === 'az') list.sort((a, b) => a.title.localeCompare(b.title));
    else list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return list;
  }

  function renderFilters(all) {
    // Password-locked videos live in their own final tab and are excluded from All/subject tabs.
    const unlockedVideos = all.filter((video) => !hasVideoPasswordLock(video));
    const lockedVideos = all.filter((video) => hasVideoPasswordLock(video));
    const subjectCounts = new Map();
    unlockedVideos.forEach((video) => {
      const subject = video.subject || 'Other';
      subjectCounts.set(subject, (subjectCounts.get(subject) || 0) + 1);
    });
    const actualSubjects = [...subjectCounts.keys()].sort((a, b) => {
      const ai = SUBJECT_ORDER.indexOf(a), bi = SUBJECT_ORDER.indexOf(b);
      if (ai < 0 && bi < 0) return a.localeCompare(b);
      if (ai < 0) return 1;
      if (bi < 0) return -1;
      return ai - bi;
    });
    const chips = [
      { subject: 'all', label: 'All videos', count: unlockedVideos.length },
      ...actualSubjects.map((subject) => ({ subject, label: subject, count: subjectCounts.get(subject) })),
      { subject: 'locked', label: '🔒 Locked', count: lockedVideos.length }
    ];
    els.filters.innerHTML = chips.map((chip) => `<button class="filter-chip ${selectedSubject === chip.subject ? 'active' : ''}" data-subject="${safeText(chip.subject)}" type="button">${safeText(chip.label)} <span>${chip.count}</span></button>`).join('');
    els.allCount.textContent = String(unlockedVideos.length);
    document.querySelectorAll('[data-subject-count]').forEach((node) => {
      const subject = node.getAttribute('data-subject-count');
      const count = subjectCounts.get(subject) || 0;
      node.textContent = `${count} ${count === 1 ? 'lesson' : 'lessons'}`;
    });
  }

  function catalogCoverKey(scope, ...parts) {
    const normalized = parts.map((part) => String(part || '').trim().replace(/\s+/g, ' ').toLowerCase());
    return `${scope}--${encodeURIComponent(normalized.join('::'))}`;
  }

  function isCatalogPhotoKey(key) {
    return typeof key === 'string' && /^(playlist|main)--/.test(key);
  }

  function catalogCoverImageMarkup(key) {
    // A session-cached image is put in the HTML immediately to prevent a
    // thumbnail flash after refresh. Otherwise the image is loaded lazily.
    const cachedPhoto = catalogCoverCache.get(key);
    const hasCachedPhoto = typeof cachedPhoto === 'string' && cachedPhoto.startsWith('data:image/jpeg;base64,');
    const imageClass = hasCachedPhoto ? 'catalog-cover-photo' : 'catalog-cover-photo catalog-cover-pending';
    const source = hasCachedPhoto ? `src="${safeText(cachedPhoto)}"` : '';
    return `<img class="${imageClass}" data-catalog-cover-key="${safeText(key)}" ${source} alt="" aria-hidden="true" loading="lazy" decoding="async" />`;
  }

  function persistCatalogCoverCache() {
    try {
      const recent = [...catalogCoverCache.entries()]
        .filter(([key, value]) => isCatalogPhotoKey(key) && typeof value === 'string' && value.startsWith('data:image/jpeg;base64,'))
        .slice(-16);
      sessionStorage.setItem('gns-catalog-cover-cache-v1', JSON.stringify(Object.fromEntries(recent)));
    } catch (_) { /* Cache is optional; Firestore remains the permanent source. */ }
  }

  function rememberCatalogCover(key, imageData) {
    if (!isCatalogPhotoKey(key)) return;
    catalogCoverCache.delete(key);
    // null means the server confirmed that no photo has been saved for this card.
    // This prevents an empty cover lookup from repeating on every render/filter change.
    const safeValue = typeof imageData === 'string' && imageData.startsWith('data:image/jpeg;base64,') ? imageData : null;
    catalogCoverCache.set(key, safeValue);
    while (catalogCoverCache.size > 32) catalogCoverCache.delete(catalogCoverCache.keys().next().value);
    if (safeValue) persistCatalogCoverCache();
  }

  function catalogCoverButtonMarkup(key, label = 'Add / change photo') {
    if (!isAdmin || !isCatalogPhotoKey(key)) return '';
    return `<div class="catalog-cover-admin-actions"><button class="change-cover-button" data-change-catalog-cover="${safeText(key)}" type="button">${safeText(label)}</button></div>`;
  }

  function applyCatalogCoverToImage(image, dataUrl) {
    if (!image || !dataUrl) return;
    if (image.dataset.coverValue === dataUrl && !image.classList.contains('hidden')) return;
    const frame = image.closest('.playlist-catalog-preview, .video-thumbnail');
    image.onerror = () => {
      image.classList.add('hidden');
      image.dataset.coverApplied = 'no';
      frame?.querySelector('.youtube-thumbnail')?.classList.remove('hidden');
    };
    image.onload = () => {
      image.dataset.coverApplied = 'yes';
      image.dataset.coverValue = dataUrl;
      image.classList.remove('hidden', 'catalog-cover-pending');
      frame?.querySelectorAll('.youtube-thumbnail, .fallback-art, .catalog-cover-placeholder')
        .forEach((node) => node.classList.add('hidden'));
    };
    // Only switch the visible thumbnail after the new image has decoded.
    if (image.getAttribute('src') !== dataUrl) image.src = dataUrl;
    else if (image.complete && image.naturalWidth > 0) image.onload?.();
  }

  function applyCatalogCoverEverywhere(key, dataUrl) {
    document.querySelectorAll('img[data-catalog-cover-key]').forEach((image) => {
      if (image.dataset.catalogCoverKey === key) applyCatalogCoverToImage(image, dataUrl);
    });
  }

  async function loadCatalogCover(key) {
    if (!db || !currentUser || !isCatalogPhotoKey(key)) return null;
    if (catalogCoverCache.has(key)) return catalogCoverCache.get(key);
    if (catalogCoverRequests.has(key)) return catalogCoverRequests.get(key);

    const request = (async () => {
      try {
        // Server read avoids caching a temporary empty local snapshot as the permanent result.
        const snapshot = await getDocFromServer(doc(db, 'catalogCovers', key));
        const imageData = snapshot.exists() ? String(snapshot.data()?.imageData || '') : '';
        const safeImage = imageData.startsWith('data:image/jpeg;base64,') && imageData.length <= 65000
          ? imageData
          : null;
        rememberCatalogCover(key, safeImage);
        if (safeImage) applyCatalogCoverEverywhere(key, safeImage);
        return safeImage;
      } catch (error) {
        console.warn('Could not load catalog photo:', key, error);
        return null;
      } finally {
        catalogCoverRequests.delete(key);
      }
    })();
    catalogCoverRequests.set(key, request);
    return request;
  }

  const catalogCoverObserver = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          catalogCoverObserver.unobserve(entry.target);
          loadCatalogCover(entry.target.dataset.catalogCoverKey);
        });
      }, { rootMargin: '240px 0px' })
    : null;

  function observeCatalogCoverImages(root = document) {
    if (!root) return;
    catalogCoverObserver?.disconnect();
    root.querySelectorAll('img[data-catalog-cover-key]').forEach((image) => {
      const key = image.dataset.catalogCoverKey;
      if (!isCatalogPhotoKey(key)) return;
      if (catalogCoverCache.has(key)) {
        const cached = catalogCoverCache.get(key);
        if (cached) applyCatalogCoverToImage(image, cached);
        return;
      }
      if (!db || !currentUser) return;
      if (catalogCoverObserver) catalogCoverObserver.observe(image);
      else loadCatalogCover(key);
    });
  }

  function chooseCatalogCover(key) {
    if (!isAdmin || !db || !currentUser || !isCatalogPhotoKey(key)) {
      notify('Only the verified site administrator can change photos.');
      return;
    }
    selectedCatalogCoverKey = key;
    els.catalogCoverInput.value = '';
    els.catalogCoverInput.click();
  }

  function friendlyPhotoSaveError(error) {
    const code = String(error?.code || '').toLowerCase();
    if (code === 'photo/compression-failed') {
      return `Photo NOT saved: ${error?.message || 'The image could not be compressed.'}`;
    }
    if (code.includes('permission-denied')) {
      return 'Photo NOT saved: Firebase permission-denied. Publish the photo rules in Firebase Console (Firestore → Rules), then sign in again.';
    }
    if (code.includes('unauthenticated')) return 'Photo NOT saved: Admin login expired. Sign out and sign in again.';
    if (code.includes('unavailable') || code.includes('deadline-exceeded') || code.includes('network-request-failed')) return 'Photo NOT saved: Firebase connection failed. Check internet and retry.';
    if (code.includes('resource-exhausted') || code.includes('invalid-argument')) return 'Photo NOT saved: image data was too large or invalid. Choose another photo.';
    if (code.includes('failed-precondition')) return 'Photo NOT saved: Firestore database setup is incomplete. Check Firebase Console.';
    return `Photo NOT saved${code ? ` (${code})` : ''}: ${error?.message || 'unknown error'}. Check Firebase Console → Firestore → Rules.`;
  }

  async function saveSelectedCatalogCover(file) {
    const key = selectedCatalogCoverKey;
    selectedCatalogCoverKey = null;
    if (!file || !key) return;
    if (!isAdmin || !db || !currentUser || !isCatalogPhotoKey(key)) {
      notify('Only the verified site administrator can save photos.');
      return;
    }

    let saved = false;
    try {
      notify('Preparing photo…');
      const imageData = await compressPlaylistPhoto(file);
      if (imageData.length > 65000) throw new Error('Compressed photo is too large. Choose a smaller photo.');

      // Refresh and inspect the exact Firebase token used by Firestore Rules.
      const tokenResult = await currentUser.getIdTokenResult(true);
      const tokenEmail = String(tokenResult?.claims?.email || currentUser.email || '').trim().toLowerCase();
      const tokenVerified = tokenResult?.claims?.email_verified === true || currentUser.emailVerified === true;
      if (tokenEmail !== normalizedAdminEmail || !tokenVerified) {
        throw Object.assign(new Error('Sign in with the verified site Admin email before saving photos.'), { code: 'admin/not-authorized' });
      }

      const coverRef = doc(db, 'catalogCovers', key);
      // setDoc resolves only after Firestore acknowledges the server write.
      await setDoc(coverRef, {
        imageData,
        updatedAt: serverTimestamp()
      }, { merge: false });

      // Read from the server (not the local cache) and compare the saved bytes.
      const confirmed = await getDocFromServer(coverRef);
      const savedImage = confirmed.exists() ? String(confirmed.data()?.imageData || '') : '';
      if (!confirmed.exists() || savedImage !== imageData) {
        throw Object.assign(new Error('Firestore write returned, but the saved image did not match. Please retry.'), { code: 'photo/verification-failed' });
      }

      rememberCatalogCover(key, savedImage);
      applyCatalogCoverEverywhere(key, savedImage);
      saved = true;
      notify('Photo saved to Firebase. It will remain after refresh.');
    } catch (error) {
      console.error('Catalog photo save failed:', { key, code: error?.code, message: error?.message, error });
      const code = String(error?.code || '').toLowerCase();
      if (code === 'admin/not-authorized') notify(error.message);
      else notify(friendlyPhotoSaveError(error));
    } finally {
      els.catalogCoverInput.value = '';
      if (!saved) {
        // Do not keep an unsaved/optimistic image in the cache.
        catalogCoverCache.delete(key);
      }
    }
  }

function renderPlaylistGroups(videos) {
  const mainGroups = new Map();

  function getTime(value) {
    if (typeof value === 'number') return value;

    if (typeof value === 'string') {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) return n;

      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }

    if (value && typeof value === 'object') {
      if (typeof value.toMillis === 'function') return value.toMillis();
      if (Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
    }

    return 0;
  }

  videos.forEach((video) => {
    const subject = String(video.subject || 'Other').trim() || 'Other';
    const rawMainName = String(video.mainPlaylist || 'General')
  .trim()
  .replace(/\s+/g, ' ') || 'General';

const mainName = (() => {
  const key = rawMainName.toLowerCase();
  if (key === 'season paper discussion 2027' || key === 'amila sir(ch) paper discussion 2027' || key === 'amila sir (ch) paper discussion 2027') {
    return 'Amila Sir Paper Discussion 2027';
  }
  if (key === 'home work discussion' || key === 'anuradha sir home work discussion') {
    return 'Anuradha sir Home Work Discussion 2027';
  }
  return rawMainName;
})();
    const lessonName = String(video.playlist || 'General videos').trim() || 'General videos';

    const mainKey = `${subject.toLowerCase()}::${mainName.toLowerCase()}`;
    const lessonKey = `${mainKey}::${lessonName.toLowerCase()}`;

    if (!mainGroups.has(mainKey)) {
      mainGroups.set(mainKey, {
        key: mainKey,
        subject,
        name: mainName,
        items: [],
        lessons: new Map()
      });
    }

    const main = mainGroups.get(mainKey);
    main.items.push(video);

    if (!main.lessons.has(lessonKey)) {
      main.lessons.set(lessonKey, {
        key: lessonKey,
        name: lessonName,
        items: []
      });
    }

    main.lessons.get(lessonKey).items.push(video);
  });

  const categories = [...mainGroups.values()].map((main) => ({
    ...main,
    items: [...main.items].sort(
      (a, b) => getTime(b.createdAt) - getTime(a.createdAt)
    ),
    lessons: [...main.lessons.values()].map((lesson) => ({
      ...lesson,
      items: [...lesson.items].sort(
        (a, b) => getTime(b.createdAt) - getTime(a.createdAt)
      )
    }))
  }));

  let activeCategory = categories.find(
    (category) => category.key === activeMainCategoryKey
  );

  if (
    activeMainCategoryKey &&
    !activeCategory &&
    hasConfirmedVideoSource
  ) {
    activeMainCategoryKey = null;
    activeCategory = null;
  }

  let activeLesson = activeCategory?.lessons.find(
    (lesson) => lesson.key === activePlaylistKey
  );

  if (
    activePlaylistKey &&
    !activeLesson &&
    hasConfirmedVideoSource
  ) {
    activePlaylistKey = null;
    activeLesson = null;
  }

  const mainCards = categories.map((main, index) => {
    const title = (selectedSubject === 'all' || selectedSubject === 'locked')
      ? `${main.subject} · ${main.name}`
      : main.name;

    const newest = main.items[0];
    const mainCoverKey = catalogCoverKey('main', main.subject, main.name);

    return `
      <article class="playlist-catalog-card">
        <button
          class="playlist-catalog-preview"
          data-open-main-category="${safeText(main.key)}"
          type="button"
          aria-label="Open ${safeText(title)}"
        >
          ${newest ? thumbnailMarkup(newest, index < 2, mainCoverKey) : ''}
          <span class="playlist-catalog-preview-overlay">View playlists ↗</span>
        </button>

        <div class="playlist-catalog-info">
          <button
            class="playlist-catalog-title"
            data-open-main-category="${safeText(main.key)}"
            type="button"
          >${safeText(title)}</button>

          <div class="playlist-catalog-footer">
            <span>${main.lessons.length} playlists</span>
            <button
              class="playlist-toggle"
              data-open-main-category="${safeText(main.key)}"
              type="button"
            >View playlists ↗</button>
          </div>
          ${catalogCoverButtonMarkup(mainCoverKey, 'Add / change Main Playlist photo')}
        </div>
      </article>
    `;
  }).join('');

  const lessonCards = activeCategory
    ? activeCategory.lessons.map((lesson, index) => {
        const newest = lesson.items[0];
        const coverKey = catalogCoverKey('playlist', activeCategory.subject, activeCategory.name, lesson.name);

        return `
          <article class="playlist-catalog-card">
            <button
              class="playlist-catalog-preview"
              data-open-lesson-playlist="${safeText(lesson.key)}"
              type="button"
              aria-label="Open ${safeText(lesson.name)}"
            >
              ${newest ? thumbnailMarkup(newest, index < 2, coverKey) : ''}
              <span class="playlist-catalog-preview-overlay">View videos ↗</span>
            </button>

            <div class="playlist-catalog-info">
              <button
                class="playlist-catalog-title"
                data-open-lesson-playlist="${safeText(lesson.key)}"
                type="button"
              >${safeText(lesson.name)}</button>

              <div class="playlist-catalog-footer">
                <span>${lesson.items.length} videos</span>
                <button
                  class="playlist-toggle"
                  data-open-lesson-playlist="${safeText(lesson.key)}"
                  type="button"
                >View videos ↗</button>
              </div>
              ${catalogCoverButtonMarkup(coverKey, 'Add / change Playlist photo')}
            </div>
          </article>
        `;
      }).join('')
    : '';
  const loadingPage = `
    <section class="route-skeleton-grid" aria-hidden="true">
      <span class="route-skeleton-card"></span><span class="route-skeleton-card"></span><span class="route-skeleton-card"></span>
    </section>
  `;

  const loadErrorPage = `
    <section class="route-empty-state" role="alert">
      <h2>Could not load the class library</h2>
      <p>There was a problem connecting to the video list. Please reload this page or return to the Library.</p>
      <a class="button button-primary" href="library.html">Back to library</a>
    </section>
  `;

  const mainPage = activeCategory ? `
    <section class="playlist-route-page" aria-label="Main playlist contents">
      <a class="playlist-route-back" href="library.html">← Back to Library</a>
      <header class="playlist-route-header">
        <div class="playlist-route-heading-copy">
          <span class="playlist-eyebrow">MAIN PLAYLIST · ${safeText(activeCategory.subject)}</span>
          <h1>${safeText(activeCategory.name)}</h1>
          <p>Choose a lesson playlist to view its videos.</p>
          <span class="playlist-route-count">${activeCategory.lessons.length} playlists</span>
        </div>
      </header>
      <div class="playlist-catalog-grid">${lessonCards}</div>
    </section>
  ` : '';

  const activePlaylistCoverKey = activeCategory && activeLesson
    ? catalogCoverKey('playlist', activeCategory.subject, activeCategory.name, activeLesson.name)
    : '';

  const lessonPage = activeLesson ? `
    <section class="playlist-route-page" aria-label="Lesson playlist videos">
      <a class="playlist-route-back" href="${routeUrl('main-playlist', { category: activeCategory.key, subject: selectedSubject })}">← Back to Main Playlist</a>
      <header class="playlist-route-header">
        <div class="playlist-route-heading-copy">
          <span class="playlist-eyebrow">${safeText(activeCategory.subject)} · PLAYLIST</span>
          <h1>${safeText(activeLesson.name)}</h1>
          <p>Videos in this playlist</p>
          <span class="playlist-route-count">${activeLesson.items.length} videos</span>
          ${catalogCoverButtonMarkup(catalogCoverKey('playlist', activeCategory.subject, activeCategory.name, activeLesson.name), 'Change Playlist photo')}
        </div>
      </header>
      <div class="playlist-view-grid">
        ${activeLesson.items.map((video, index) => renderVideoCard(video, index, activePlaylistCoverKey)).join('')}
      </div>
    </section>
  ` : '';

  if (pageRoute === 'main-playlist') {
    if (!hasResolvedVideoSource) return loadingPage;
    if (videoSourceLoadError) return loadErrorPage;
    if (!mainPage && !hasConfirmedVideoSource) return loadingPage;
    return mainPage || '<section class="route-empty-state"><h2>Main playlist not found</h2><p>This playlist may have been removed, or the link may be outdated.</p><a class="button button-primary" href="library.html">Back to library</a></section>';
  }

  if (pageRoute === 'playlist') {
    if (!hasResolvedVideoSource) return loadingPage;
    if (videoSourceLoadError) return loadErrorPage;
    if (!lessonPage && !hasConfirmedVideoSource) return loadingPage;
    return lessonPage || '<section class="route-empty-state"><h2>Playlist not found</h2><p>This playlist may have been removed, or the link may be outdated.</p><a class="button button-primary" href="library.html">Back to library</a></section>';
  }

  return `
    <div class="playlist-catalog-root">
      <div class="playlist-catalog-grid">${mainCards}</div>
    </div>
  `;
}
  function render() {
    const all = getAllVideos();
    const filtered = currentFilteredVideos();
    renderFilters(all);
    const publicVideoCount = Number.isInteger(publicLibraryStats?.videoCount)
      ? publicLibraryStats.videoCount
      : null;
    const publicSubjectCount = Number.isInteger(publicLibraryStats?.subjectCount)
      ? publicLibraryStats.subjectCount
      : null;
    const displayedVideoCount = !firebaseConfigured
      ? all.length
      : currentUser
        ? (hasLoadedSharedVideos ? all.length : '…')
        : (publicVideoCount === null ? '—' : publicVideoCount);
    const displayedSubjectCount = !firebaseConfigured
      ? new Set(all.map((video) => video.subject)).size
      : currentUser
        ? (hasLoadedSharedVideos ? new Set(all.map((video) => video.subject)).size : '…')
        : (publicSubjectCount === null ? '—' : publicSubjectCount);
    const displayedSavedCount = currentUser && hasLoadedSharedVideos
      ? all.filter((video) => saved.has(video.id)).length
      : saved.size;
    els.statVideos.textContent = String(displayedVideoCount);
    els.statSubjects.textContent = String(displayedSubjectCount);
    els.statSaved.textContent = String(displayedSavedCount);
    els.videoGrid.innerHTML = renderPlaylistGroups(filtered);
    observeCatalogCoverImages(document);

    const libraryRoute = pageRoute === 'library' || pageRoute === 'subjects';
    const waitingForLibraryData = firebaseConfigured && libraryRoute
      && (!initialAuthStateReady || !currentUser || !hasResolvedVideoSource);
    if (waitingForLibraryData) {
      els.videoGrid.innerHTML = '<div class="route-skeleton-grid library-skeleton-grid" aria-hidden="true"><span class="route-skeleton-card"></span><span class="route-skeleton-card"></span><span class="route-skeleton-card"></span></div>';
      els.videoGrid.classList.remove('hidden');
      els.emptyState.classList.add('hidden');
      els.resultsLabel.textContent = 'Loading lessons…';
      els.clearFilters.classList.add('hidden');
      els.favoritesToggle.setAttribute('aria-pressed', String(onlySaved));
      return;
    }

    if (firebaseConfigured && libraryRoute && videoSourceLoadError && !hasLoadedSharedVideos) {
      els.videoGrid.classList.add('hidden');
      els.emptyState.classList.remove('hidden');
      els.emptyState.querySelector('h3').textContent = 'Could not load the lessons';
      els.emptyState.querySelector('p').textContent = 'Please check your internet connection and reload the Library.';
      els.emptyState.querySelector('.empty-tip').textContent = '';
      els.resultsLabel.textContent = 'Library connection problem';
      return;
    }

    const noVideosAtAll = all.length === 0;
    const unlockedCount = all.filter((video) => !hasVideoPasswordLock(video)).length;
    const lockedCount = all.length - unlockedCount;
    const visibleCollectionCount = selectedSubject === 'locked' ? lockedCount : unlockedCount;
    const isPlaylistRoute = pageRoute === 'main-playlist' || pageRoute === 'playlist';
    if (libraryRoute && noVideosAtAll && !hasConfirmedVideoSource && !videoSourceLoadError) {
      els.videoGrid.innerHTML = '<div class="route-skeleton-grid library-skeleton-grid" aria-hidden="true"><span class="route-skeleton-card"></span><span class="route-skeleton-card"></span><span class="route-skeleton-card"></span></div>';
      els.videoGrid.classList.remove('hidden');
      els.emptyState.classList.add('hidden');
      els.resultsLabel.textContent = 'Loading lessons…';
      return;
    }
    if (isPlaylistRoute) {
      // These are real pages, so keep the route content visible while data loads.
      els.videoGrid.classList.remove('hidden');
      els.emptyState.classList.add('hidden');
    } else {
      els.videoGrid.classList.toggle('hidden', noVideosAtAll || filtered.length === 0);
      els.emptyState.classList.toggle('hidden', !noVideosAtAll && filtered.length !== 0);
    }
    if (noVideosAtAll) {
      if (isAdmin) {
        els.emptyState.querySelector('h3').textContent = 'Your next great lesson starts here.';
        els.emptyState.querySelector('p').textContent = 'Add a YouTube lesson and it will be published to the shared library for everyone.';
        els.emptyState.querySelector('.empty-tip').textContent = 'Only your authorised Google account can publish or remove videos.';
      } else {
        els.emptyState.querySelector('h3').textContent = firebaseConfigured ? 'No lessons published yet.' : 'The library is being set up.';
        els.emptyState.querySelector('p').textContent = firebaseConfigured
          ? 'New class videos will appear here after the library owner publishes them.'
          : 'The library owner is setting up secure publishing. Please check back soon.';
        els.emptyState.querySelector('.empty-tip').textContent = '';
      }
    } else if (filtered.length === 0) {
      let emptyTitle = 'No videos match this search.';
      let emptyMessage = 'Try another keyword or subject, or clear the filters to see the full library.';
      if (onlySaved) {
        emptyTitle = 'Nothing saved just yet.';
        emptyMessage = 'Tap the heart on any lesson to keep it here for your next revision session.';
      } else if (selectedSubject === 'locked') {
        emptyTitle = lockedCount === 0 ? 'No password-locked videos yet.' : 'No locked videos match this search.';
        emptyMessage = lockedCount === 0
          ? 'Videos with a viewing password will appear in this tab.'
          : 'Try another keyword or clear the search to see all locked videos.';
      } else if (selectedSubject === 'all' && unlockedCount === 0 && lockedCount > 0) {
        emptyTitle = 'All videos are password locked.';
        emptyMessage = 'Open the 🔒 Locked tab at the end of the filters to find these lessons.';
      }
      els.emptyState.querySelector('h3').textContent = emptyTitle;
      els.emptyState.querySelector('p').textContent = emptyMessage;
      els.emptyState.querySelector('.empty-tip').textContent = '';
      els.videoGrid.classList.add('hidden');
      els.emptyState.classList.remove('hidden');
    }
    if (noVideosAtAll) els.resultsLabel.textContent = 'A fresh start — add your first lesson';
    else els.resultsLabel.textContent = `Showing ${filtered.length} of ${visibleCollectionCount} ${visibleCollectionCount === 1 ? 'video' : 'videos'}`;
    const changed = !!els.search.value || selectedSubject !== 'all' || onlySaved;
    els.clearFilters.classList.toggle('hidden', !changed);
    els.favoritesToggle.setAttribute('aria-pressed', String(onlySaved));
    els.favoritesToggle.innerHTML = onlySaved ? '<span>♥</span>' : '<span>♡</span>';
    els.favoritesToggle.title = onlySaved ? 'Show all videos' : 'Show saved videos';
    document.querySelectorAll('.filter-chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.subject === selectedSubject));
    handlePageRoute();
  }

  function goToLoginDestinationIfReady() {
    if (pageRoute !== 'login' || !currentUser) return;
    goToSafeDestinationAfterLogin();
  }

  function goToSafeDestinationAfterLogin() {
    const destination = safeLoginDestination();
    // Avoid reloading a login page when a browser back/forward restored it.
    if (destination !== currentRelativeUrl()) window.location.replace(destination);
  }

  function handlePageRoute() {
    if (pageRoute === 'login') {
      if (currentUser) { goToSafeDestinationAfterLogin(); return; }
      userAuthModal?.classList.remove('hidden');
      setUserAuthMode(routeParams.get('mode') === 'register' ? 'register' : 'login');
      if (!firebaseConfigured) setUserAuthMessage('The site owner needs to finish Firebase Authentication setup before accounts can sign in.');
      return;
    }

    if (protectedRoutes.has(pageRoute) && !currentUser) return;

    if (pageRoute === 'add-video') {
      if (!isAdmin || !db) {
        if (currentUser) { notify('Only the verified site administrator can add videos.'); goToRoute('library', {}, true); }
        return;
      }
      const key = 'add-video';
      if (routeActionKey !== key) {
        routeActionKey = key;
        const subject = routeParams.get('subject') || '';
        openAddModal(subject, true);
      }
      return;
    }

    if (pageRoute === 'unlock-video' || pageRoute === 'watch') {
      if (!hasResolvedVideoSource || videoSourceLoadError) return;
      const id = routeParams.get('video') || '';
      const key = `${pageRoute}:${id}`;
      if (routeActionKey === key) return;
      const video = getAllVideos().find((item) => item.id === id);
      if (!video && !hasConfirmedVideoSource) return;
      if (!video) {
        routeActionKey = key;
        notify('This video could not be found in the library.');
        goToRoute('library', {}, true);
        return;
      }
      routeActionKey = key;
      if (pageRoute === 'watch') {
        if (hasVideoPasswordLock(video) && !isVideoUnlocked(video)) {
          goToRoute('unlock-video', { video: video.id }, true);
          return;
        }
        openPlayer(video);
      } else {
        if (!hasVideoPasswordLock(video) || isVideoUnlocked(video)) {
          goToRoute('watch', { video: video.id }, true);
          return;
        }
        pendingPasswordVideo = video;
        els.videoUnlockPassword.value = '';
        els.videoPasswordError.textContent = '';
        els.videoPasswordError.classList.add('hidden');
        els.videoPasswordVideoTitle.textContent = video.title || 'Class video';
        els.videoPasswordModal.classList.remove('hidden');
        setTimeout(() => els.videoUnlockPassword.focus(), 25);
      }
    }
  }

 function openAddModal(subject = '', alreadyOnAddPage = false) {
    if (!alreadyOnAddPage && pageRoute !== 'add-video') {
      try { sessionStorage.setItem('gns-return-add', currentRelativeUrl()); } catch (_) { /* Optional return memory. */ }
      goToRoute('add-video', subject ? { subject } : {});
      return;
    }
    if (!isAdmin || !db) {
      notify(firebaseConfigured ? 'Only the authorised site owner can add videos.' : 'Admin uploads are not configured yet. Follow FIREBASE_SETUP_SI.md.');
      return;
    }
    lastFocus = document.activeElement;
    if (subject) {
      const subjectSelect = document.getElementById('videoSubject');
      const exists = [...subjectSelect.options].some((option) => option.value === subject || option.text === subject);
      if (!exists) {
        const option = document.createElement('option'); option.textContent = subject; option.value = subject; subjectSelect.appendChild(option);
      }
      subjectSelect.value = subject;
    }
    els.formError.classList.add('hidden');
    els.addModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('videoTitle').focus(), 25);
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
    if (els.addModal.classList.contains('hidden') && els.playerModal.classList.contains('hidden')
      && els.videoPasswordModal.classList.contains('hidden')) document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    if (modal === els.addModal && pageRoute === 'add-video') returnToSaved('add', 'library');
  }

  function requestVideoPlayback(video) {
    try { sessionStorage.setItem('gns-return-watch', currentRelativeUrl()); } catch (_) { /* Optional return memory. */ }
    if (hasVideoPasswordLock(video) && !isVideoUnlocked(video)) {
      goToRoute('unlock-video', { video: video.id });
    } else {
      goToRoute('watch', { video: video.id });
    }
  }

  function closeVideoPasswordModal(keepScrollLocked = false) {
    els.videoPasswordModal.classList.add('hidden');
    els.videoPasswordForm.reset();
    els.videoPasswordError.textContent = '';
    els.videoPasswordError.classList.add('hidden');
    pendingPasswordVideo = null;
    if (!keepScrollLocked && els.addModal.classList.contains('hidden')
      && els.playerModal.classList.contains('hidden')) document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    if (!keepScrollLocked && pageRoute === 'unlock-video') returnToSaved('watch', 'library');
  }

  async function unlockVideo(event) {
    event.preventDefault();
    const video = pendingPasswordVideo;
    if (!video) return;

    const enteredPassword = String(els.videoUnlockPassword.value || '');
    if (!enteredPassword) {
      els.videoPasswordError.textContent = 'Enter the password for this video.';
      els.videoPasswordError.classList.remove('hidden');
      els.videoUnlockPassword.focus();
      return;
    }

    const submitButton = els.videoPasswordForm.querySelector('button[type="submit"]');
    const originalButtonText = submitButton.innerHTML;
    submitButton.disabled = true;
    submitButton.textContent = 'Checking…';

    try {
      const enteredHash = await hashVideoPassword(enteredPassword, video.passwordSalt);
      if (!passwordHashesMatch(enteredHash, video.passwordHash)) {
        els.videoPasswordError.textContent = 'That password is incorrect. Please try again.';
        els.videoPasswordError.classList.remove('hidden');
        els.videoUnlockPassword.select();
        return;
      }

      try { sessionStorage.setItem(`gns-video-unlocked:${video.id}`, 'yes'); } catch (_) { /* Unlock lasts for this page only if storage is unavailable. */ }
      goToRoute('watch', { video: video.id }, true);
    } catch (error) {
      console.error('Video password check failed:', error);
      els.videoPasswordError.textContent = 'Could not check the password. Please refresh the site and try again.';
      els.videoPasswordError.classList.remove('hidden');
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = originalButtonText;
    }
  }

 function openPlayer(video) {
  const videoId = getYoutubeId(video.url);

  if (!videoId) {
    if (isAdmin) window.open(video.url, '_blank', 'noopener,noreferrer');
    else notify('This lesson can only be opened in the class player.');
    return;
  }

  lastFocus = document.activeElement;

  document.getElementById('playerTitle').textContent = video.title;
  document.getElementById('playerSubject').textContent =
    video.subject.toUpperCase();
  document.getElementById('playerTeacher').textContent =
    video.teacher || 'GNS Class Library';
  document.getElementById('playerDescription').textContent =
    video.description || '';
  const openYoutubeLink = document.getElementById('openYoutubeLink');
  if (isAdmin) {
    openYoutubeLink.href = video.url;
    openYoutubeLink.classList.remove('hidden');
    openYoutubeLink.removeAttribute('aria-hidden');
    openYoutubeLink.removeAttribute('tabindex');
  } else {
    openYoutubeLink.removeAttribute('href');
    openYoutubeLink.classList.add('hidden');
    openYoutubeLink.setAttribute('aria-hidden', 'true');
    openYoutubeLink.setAttribute('tabindex', '-1');
  }

  // Move the player outside all playlist windows.
  if (els.playerModal.parentElement !== document.body) {
    document.body.appendChild(els.playerModal);
  }

  // On watch.html the player is presented as the page content, not as a floating popup.
  els.playerModal.style.removeProperty('position');
  els.playerModal.style.removeProperty('inset');
  els.playerModal.style.removeProperty('z-index');

  // Non-admin embeds cannot open popups or navigate the top-level page.
  // Clipboard and Web Share permissions are withheld for every non-admin account.
  if (isAdmin) {
    els.videoFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-top-navigation-by-user-activation');
    els.videoFrame.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share');
  } else {
    els.videoFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    els.videoFrame.setAttribute('allow', 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture');
  }
  els.videoFrame.src =
    `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=1&rel=0`; 

  els.playerModal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  if (pageRoute !== 'watch') els.playerModal.querySelector('.modal-close')?.focus();
}

  function closePlayer() {
    els.videoFrame.src = '';
    closeModal(els.playerModal);
    if (pageRoute === 'watch') returnToSaved('watch', 'library');
  }

  function notify(message) {
    els.toastText.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3000);
  }

  function exportLibrary() {
    if (!isAdmin) { notify('Only the authorised site owner can export the library.'); return; }
    const all = getAllVideos().map(({ isLocal, ...video }) => video);
    const blob = new Blob([`${JSON.stringify(all, null, 2)}\n`], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = 'videos.json'; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Library exported as videos.json');
  }

  function clearFilters() {
    els.search.value = '';
    selectedSubject = 'all';
    onlySaved = false;
    activeMainCategoryKey = null;
    activePlaylistKey = null;
    render();
  }

  async function addVideo(event) {
    event.preventDefault();
    if (!isAdmin || !db) { notify('Only the authorised site owner can publish videos.'); return; }
    const form = new FormData(els.addForm);
    const url = String(form.get('url') || '').trim();
    if (!isValidYouTubeUrl(url)) {
      els.formError.textContent = 'Please enter a valid YouTube video URL, such as youtube.com/watch?v=… or youtu.be/…';
      els.formError.classList.remove('hidden');
      document.getElementById('videoUrl').focus();
      return;
    }
    // A password is optional. A blank field publishes a normal, unlocked video.
    const videoPassword = String(form.get('videoPassword') || '');
    const wantsPasswordLock = videoPassword.trim().length > 0;
    let passwordSalt;
    let passwordHash;

    if (wantsPasswordLock) {
      if (videoPassword.length < 4) {
        els.formError.textContent = 'If you set a video password, it must contain at least 4 characters. Leave it blank for no password.';
        els.formError.classList.remove('hidden');
        document.getElementById('videoPassword').focus();
        return;
      }

      try {
        passwordSalt = createVideoPasswordSalt();
        passwordHash = await hashVideoPassword(videoPassword, passwordSalt);
      } catch (error) {
        console.error('Could not create video password lock:', error);
        els.formError.textContent = 'Could not create the video password lock. Please open the website over HTTPS and try again.';
        els.formError.classList.remove('hidden');
        return;
      }
    }

    const videoData = {
      id: makeId(), title: form.get('title'), subject: form.get('subject'), mainPlaylist: form.get('mainPlaylist'), playlist: form.get('playlist'), teacher: form.get('teacher'),
      url, description: form.get('description'), createdAt: Date.now()
    };
    // Add password metadata only when the owner chose to lock this video.
    if (wantsPasswordLock) {
      videoData.passwordSalt = passwordSalt;
      videoData.passwordHash = passwordHash;
    }

    const next = normalizeVideo(videoData);
    if (!next) return;
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'videos', next.id), next);
      await batch.commit();
      selectedSubject = next.subject;
      onlySaved = false;
      els.search.value = '';
      els.sort.value = 'newest';
      els.addForm.reset();
      els.addModal.classList.add('hidden');
      notify('Video published to the shared library.');
      goToRoute('library', { subject: next.subject });
    } catch (error) {
      console.error('Publishing failed:', error);
      els.formError.textContent = 'Could not publish the video. Check Firestore rules, admin email and sign-in setup.';
      els.formError.classList.remove('hidden');
    }
  }

  function importLibraryFile(file) {
    if (!file) return;
    if (!isAdmin || !db) { notify('Only the authorised site owner can import videos.'); els.importFile.value = ''; return; }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!Array.isArray(data)) throw new Error('The JSON file must contain a list of videos.');
        const normalized = data.map(normalizeVideo).filter(Boolean);
        if (data.length && normalized.length === 0) throw new Error('No valid YouTube video entries were found in that file.');
        if (normalized.length > 2000) throw new Error('Please import at most 2,000 videos at a time.');
        for (let i = 0; i < normalized.length; i += 400) {
          const batch = writeBatch(db);
          normalized.slice(i, i + 400).forEach((video) => {
            batch.set(doc(db, 'videos', video.id), video);
          });
          await batch.commit();
        }
        selectedSubject = 'all'; onlySaved = false;
        notify(`Published ${normalized.length} video${normalized.length === 1 ? '' : 's'} to the shared library.`);
      } catch (error) {
        console.error('Import failed:', error);
        notify(error.message || 'Could not import that JSON file. Check Firestore permissions.');
      }
      els.importFile.value = '';
    };
    reader.onerror = () => { notify('Could not read the selected file.'); els.importFile.value = ''; };
    reader.readAsText(file);
  }

  async function deletePublishedVideo(id) {
    if (!isAdmin || !db) { notify('Only the authorised site owner can remove videos.'); return; }
    if (!window.confirm('Remove this video from the public library?')) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'videos', id));
      batch.delete(doc(db, 'lessonCovers', id));
      await batch.commit();
      saved.delete(id); storeSaved();
      notify('Video removed from the shared library.');
    } catch (error) {
      console.error('Delete failed:', error);
      notify('Could not remove this video. Check Firestore rules and admin sign-in.');
    }
  }

  let userAuthMode = 'login';

  const userAuthModal = document.getElementById('userAuthModal');
  const userAuthForm = document.getElementById('userAuthForm');
  const userAuthTitle = document.getElementById('userAuthTitle');
  const userAuthDescription = document.getElementById('userAuthDescription');
  const userAuthSubmit = document.getElementById('userAuthSubmit');
  const userAuthToggle = document.getElementById('userAuthToggle');
  const userAuthCloseIcon = document.getElementById('userAuthCloseIcon');
  const userAuthGoogleBtn = document.getElementById('userAuthGoogleBtn');
  const userAuthReset = document.getElementById('userAuthReset');
  const userAuthMessage = document.getElementById('userAuthMessage');
  const userAuthEmail = document.getElementById('userAuthEmail');
  const userAuthPassword = document.getElementById('userAuthPassword');

  function setUserAuthMode(mode) {
    userAuthMode = mode === 'register' ? 'register' : 'login';
    const registering = userAuthMode === 'register';
    userAuthTitle.textContent = registering ? 'Create your account' : 'Login';
    userAuthDescription.textContent = registering
      ? 'Create an account to access class playlists.'
      : 'Sign in to explore your class playlists.';
    userAuthSubmit.textContent = registering ? 'Create account' : 'Login';
    userAuthToggle.textContent = registering
      ? 'Already have an account? Login'
      : 'New here? Create an account';
    userAuthPassword.autocomplete = registering ? 'new-password' : 'current-password';
    userAuthMessage.textContent = '';
    userAuthMessage.classList.remove('is-error', 'is-success');
  }

  function setUserAuthMessage(message, type = 'error') {
    userAuthMessage.textContent = message;
    userAuthMessage.classList.toggle('is-error', type === 'error');
    userAuthMessage.classList.toggle('is-success', type === 'success');
  }

  function openUserAuthModal(mode = 'login', requestedPage = 'library', keepPending = false) {
    pageBeforeAuthModal = currentPage;
    if (!keepPending) pendingPageAfterAuth = requestedPage;
    setUserAuthMode(mode);
    userAuthModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => userAuthEmail.focus(), 40);
  }

  function closeUserAuthModal() {
    if (pageRoute === 'login') { goToRoute('home'); return; }
    userAuthModal.classList.add('hidden');
    if (els.addModal.classList.contains('hidden') && els.playerModal.classList.contains('hidden')) {
      document.body.style.overflow = '';
    }
    pendingPageAfterAuth = null;
    pendingSubjectAfterAuth = null;
    pendingFromInitialHash = false;
    const returnHash = activeNavTarget === 'home' ? 'top' : activeNavTarget;
    history.replaceState({ page: currentPage }, '', `${location.pathname}${location.search}#${returnHash}`);
    if (currentPage !== pageBeforeAuthModal) {
      showPage(pageBeforeAuthModal, { push: false, scroll: false });
    }
  }

  function showPage(target, options = {}) {
    const { push = false, scroll = true } = options;
    const allowedTargets = ['home', 'library', 'subjects', 'about'];
    if (!allowedTargets.includes(target)) target = 'home';

    // Keep CSS route visibility in sync with the section selected in this document.
    document.body.dataset.pageRoute = target;

    if ((target === 'library' || target === 'subjects') && !currentUser) {
      pendingPageAfterAuth = target;
      openUserAuthModal('login', target, true);
      if (!firebaseConfigured) {
        setUserAuthMessage('The site owner needs to finish Firebase Authentication setup before accounts can sign in.');
      }
      return;
    }

    activeNavTarget = target;
    currentPage = target === 'subjects' ? 'library' : target;
    document.body.dataset.activePage = currentPage;

    const homeVisible = currentPage === 'home';
    document.querySelector('.hero')?.classList.toggle('page-view-hidden', !homeVisible);
    document.querySelector('.quick-stats')?.classList.toggle('page-view-hidden', !homeVisible);
    document.querySelector('.member-stats')?.classList.toggle('page-view-hidden', !homeVisible);
    document.getElementById('library')?.classList.toggle('page-view-hidden', currentPage !== 'library');
    document.getElementById('subjects')?.classList.toggle('page-view-hidden', currentPage !== 'library');
    document.getElementById('about')?.classList.toggle('page-view-hidden', currentPage !== 'about');

    document.querySelectorAll('.main-nav [data-page-target]').forEach((link) => {
      link.classList.toggle('active', link.dataset.pageTarget === activeNavTarget);
    });

    if (push) {
      const hash = target === 'home' ? 'top' : target;
      history.pushState({ page: target }, '', `${location.pathname}${location.search}#${hash}`);
    }

    if (scroll) {
      const section = target === 'home'
        ? document.getElementById('top')
        : target === 'about'
          ? document.getElementById('about')
          : target === 'subjects'
            ? document.getElementById('subjects')
            : document.getElementById('library');
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (target === 'library' || target === 'subjects') render();
  }

  async function navigateTo(target) {
    if ((target === 'library' || target === 'subjects') && auth && !initialAuthStateReady) {
      await initialAuthState;
    }
    if (target === 'home' || target === 'about') {
      goToRoute(target);
      return;
    }
    if (target === 'library' || target === 'subjects') {
      const destination = routeUrl(target, target === 'library' && selectedSubject !== 'all' ? { subject: selectedSubject } : {});
      if (!currentUser) { sendToLogin(destination); return; }
      goToRoute(target, target === 'library' && selectedSubject !== 'all' ? { subject: selectedSubject } : {});
    }
  }

  els.userAuthBtn.addEventListener('click', async () => {
    if (auth && !initialAuthStateReady) await initialAuthState;
    if (currentUser) goToRoute('library');
    else sendToLogin(routeUrl('library'));
  });
  userAuthToggle.addEventListener('click', () => setUserAuthMode(userAuthMode === 'login' ? 'register' : 'login'));
  userAuthCloseIcon.addEventListener('click', closeUserAuthModal);

  userAuthForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!firebaseConfigured || !auth) {
      setUserAuthMessage('Firebase is not configured. Please contact the site owner.');
      return;
    }

    const email = userAuthEmail.value.trim();
    const password = userAuthPassword.value;
    userAuthSubmit.disabled = true;
    userInitiatedAuthInProgress = true;
    setUserAuthMessage('');

    try {
      await authPersistencePromise;
      if (userAuthMode === 'register') {
        await createUserWithEmailAndPassword(auth, email, password);
        notify('Account created. Click “Explore the library” to continue.');
      } else {
        await signInWithEmailAndPassword(auth, email, password);
        notify('Login successful. Click “Explore the library” to continue.');
      }
      userAuthModal.classList.add('hidden');
      document.body.style.overflow = '';
      userAuthForm.reset();
      if (pageRoute === 'login') goToSafeDestinationAfterLogin();
    } catch (error) {
      userInitiatedAuthInProgress = false;
      console.error('User authentication failed:', error);
      const messages = {
        'auth/email-already-in-use': 'This email already has an account. Please log in instead.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/weak-password': 'Choose a stronger password with at least 6 characters.',
        'auth/invalid-credential': 'Email or password is incorrect.',
        'auth/user-disabled': 'This account has been disabled.',
        'auth/too-many-requests': 'Too many attempts. Please try again later.',
        'auth/network-request-failed': 'Network connection failed. Check your internet and try again.'
      };
      setUserAuthMessage(messages[error.code] || 'Could not sign in. Please check your details and try again.');
    } finally {
      userAuthSubmit.disabled = false;
    }
  });

  userAuthGoogleBtn.addEventListener('click', async () => {
    if (!firebaseConfigured || !auth) {
      setUserAuthMessage('Firebase is not configured. Please contact the site owner.');
      return;
    }
    userAuthGoogleBtn.disabled = true;
    userInitiatedAuthInProgress = true;
    try {
      await authPersistencePromise;
      await signInWithPopup(auth, new GoogleAuthProvider());
      userAuthModal.classList.add('hidden');
      document.body.style.overflow = '';
      if (pageRoute === 'login') goToSafeDestinationAfterLogin();
      notify('Google sign-in successful.');
    } catch (error) {
      userInitiatedAuthInProgress = false;
      console.error('Google sign-in failed:', error);
      const messages = {
        'auth/popup-blocked': 'Your browser blocked the Google sign-in popup. Allow popups and try again.',
        'auth/unauthorized-domain': 'Add niwansathsara.github.io under Firebase Authentication → Settings → Authorized domains.',
        'auth/popup-closed-by-user': 'The Google sign-in window was closed before finishing.'
      };
      setUserAuthMessage(messages[error.code] || 'Google sign-in failed. Check that Google sign-in is enabled in Firebase.');
    } finally {
      userAuthGoogleBtn.disabled = false;
    }
  });

  userAuthReset.addEventListener('click', async () => {
    if (!firebaseConfigured || !auth) {
      setUserAuthMessage('Firebase is not configured. Please contact the site owner.');
      return;
    }
    const email = userAuthEmail.value.trim();
    if (!email) {
      setUserAuthMessage('Enter your email address first.');
      userAuthEmail.focus();
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      setUserAuthMessage('If an account uses this email, password reset instructions have been sent.', 'success');
    } catch (error) {
      console.error('Password reset failed:', error);
      setUserAuthMessage('Could not send reset instructions. Check the email and try again.');
    }
  });

  els.userAccountBtn.addEventListener('click', () => {
    const open = els.userAccountBtn.getAttribute('aria-expanded') === 'true';
    els.userAccountBtn.setAttribute('aria-expanded', String(!open));
    els.userAccountDropdown.classList.toggle('hidden', open);
  });

  els.userSignOutBtn.addEventListener('click', async () => {
    els.userAccountDropdown.classList.add('hidden');
    els.userAccountBtn.setAttribute('aria-expanded', 'false');
    if (!auth) return;
    try {
      if (db && currentUser?.uid) {
        try { await deleteDoc(doc(db, 'sitePresence', currentUser.uid)); } catch (_) { /* Presence naturally expires if cleanup is blocked. */ }
      }
      await signOut(auth);
      notify('You have signed out.');
    } catch (error) {
      console.error('Sign-out failed:', error);
      notify('Could not sign out. Please try again.');
    }
  });

  document.addEventListener('click', (event) => {
    if (!els.userAccountWrap.contains(event.target)) {
      els.userAccountDropdown.classList.add('hidden');
      els.userAccountBtn.setAttribute('aria-expanded', 'false');
    }
  });

  document.querySelectorAll('[data-page-target]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      navigateTo(link.dataset.pageTarget);
      const mobileMenu = document.getElementById('mobileMenu');
      mobileMenu?.setAttribute('aria-expanded', 'false');
      document.querySelector('.main-nav')?.classList.remove('menu-open');
      if (document.querySelector('.main-nav')) document.querySelector('.main-nav').style.display = '';
    });
  });

  window.addEventListener('popstate', async () => {
    const target = String(location.hash || '#top').slice(1);
    if (target === 'about' || target === 'top') {
      pendingPageAfterAuth = null;
      showPage(target === 'top' ? 'home' : 'about', { push: false, scroll: true });
    } else if (target === 'library' || target === 'subjects') {
      if (auth && !initialAuthStateReady) await initialAuthState;
      if (!currentUser) {
        pendingPageAfterAuth = target;
        openUserAuthModal('login', target, true);
      } else {
        showPage(target, { push: false, scroll: true });
      }
    }
  });

  userAuthModal.addEventListener('click', (event) => {
    if (pageRoute === 'login') return;
    if (event.target === userAuthModal) closeUserAuthModal();
  });

  document.getElementById('openAddModal').addEventListener('click', () => openAddModal());
  ['heroAddBtn', 'sectionAddBtn', 'emptyAddBtn', 'subjectsAddBtn'].forEach((id) => document.getElementById(id)?.addEventListener('click', () => openAddModal()));
  document.querySelectorAll('[data-close-modal]').forEach((button) => button.addEventListener('click', () => closeModal(els.addModal)));
  document.querySelector('[data-close-player]').addEventListener('click', closePlayer);
  els.addForm.addEventListener('submit', addVideo);
  els.videoPasswordForm.addEventListener('submit', unlockVideo);
  document.getElementById('closeVideoPasswordModal').addEventListener('click', () => closeVideoPasswordModal());
  document.getElementById('cancelVideoPassword').addEventListener('click', () => closeVideoPasswordModal());
  document.getElementById('exportBtn').addEventListener('click', exportLibrary);
  document.getElementById('importBtn').addEventListener('click', () => els.importFile.click());
  els.search.addEventListener('input', render);
  els.sort.addEventListener('change', render);
  els.favoritesToggle.addEventListener('click', () => { onlySaved = !onlySaved; render(); });
  els.clearFilters.addEventListener('click', clearFilters);
els.filters.addEventListener('click', (event) => {
  const button = event.target.closest('[data-subject]');
  if (!button) return;

  selectedSubject = button.dataset.subject;
  onlySaved = false;
  activeMainCategoryKey = null;
  activePlaylistKey = null;
  els.search.value = '';

  render();
});
  els.videoGrid.addEventListener('click', (event) => {
const changeCatalogCoverButton = event.target.closest('[data-change-catalog-cover]');
if (changeCatalogCoverButton) {
  event.preventDefault();
  event.stopPropagation();
  chooseCatalogCover(changeCatalogCoverButton.dataset.changeCatalogCover);
  return;
}
const openMain = event.target.closest('[data-open-main-category]');
if (openMain) {
  try { sessionStorage.setItem('gns-return-main', currentRelativeUrl()); } catch (_) { /* Optional return memory. */ }
  goToRoute('main-playlist', { category: openMain.dataset.openMainCategory, subject: selectedSubject });
  return;
}

const openLesson = event.target.closest('[data-open-lesson-playlist]');
if (openLesson) {
  try { sessionStorage.setItem('gns-return-playlist', currentRelativeUrl()); } catch (_) { /* Optional return memory. */ }
  goToRoute('playlist', {
    category: routeParams.get('category') || activeMainCategoryKey || '',
    playlist: openLesson.dataset.openLessonPlaylist,
    subject: selectedSubject
  });
  return;
}
    const saveButton = event.target.closest('[data-save]');
    if (saveButton) {
      event.stopPropagation();
      const id = saveButton.dataset.save;
      if (saved.has(id)) { saved.delete(id); notify('Removed from saved videos'); }
      else { saved.add(id); notify('Saved for your next revision'); }
      storeSaved(); render(); return;
    }
    const deleteButton = event.target.closest('[data-delete]');
    if (deleteButton) {
      const id = deleteButton.dataset.delete;
      deletePublishedVideo(id);
      return;
    }
const playButton = event.target.closest('[data-play]');

if (playButton) {
  const video = getAllVideos().find(
    (item) => item.id === playButton.dataset.play
  );

  if (video) {
    requestVideoPlayback(video);
  }

  return;
}
  });
  document.querySelectorAll('[data-quick-subject]').forEach((button) => button.addEventListener('click', async () => {
    if (auth && !initialAuthStateReady) await initialAuthState;
    const subject = button.dataset.quickSubject;
    onlySaved = false;
    if (!currentUser) { sendToLogin(routeUrl('library', { subject })); return; }
    goToRoute('library', { subject });
  }));
  els.importFile.addEventListener('change', () => importLibraryFile(els.importFile.files?.[0]));
  els.catalogCoverInput.addEventListener('change', () => saveSelectedCatalogCover(els.catalogCoverInput.files?.[0]));

  // On mobile browsers, a page restored from the back-forward cache can retain
  // an old inline overflow lock from a modal on the previous view. Release it
  // whenever this document is restored, unless a real overlay is still open.
  function releaseStalePageScrollLock() {
    const overlayIsOpen =
      (pageRoute !== 'login' && !userAuthModal.classList.contains('hidden')) ||
      (pageRoute !== 'add-video' && !els.addModal.classList.contains('hidden')) ||
      (pageRoute !== 'watch' && !els.playerModal.classList.contains('hidden')) ||
      (pageRoute !== 'unlock-video' && !els.videoPasswordModal.classList.contains('hidden'));
    if (!overlayIsOpen) document.body.style.removeProperty('overflow');
  }
  window.addEventListener('pageshow', releaseStalePageScrollLock);

  const mobileMenu = document.getElementById('mobileMenu');
  mobileMenu.addEventListener('click', () => {
    const isOpen = mobileMenu.getAttribute('aria-expanded') === 'true';
    mobileMenu.setAttribute('aria-expanded', String(!isOpen));
    document.querySelector('.main-nav').classList.toggle('menu-open', !isOpen);
    document.querySelector('.main-nav').style.display = isOpen ? '' : 'flex';
  });


  [els.addModal, els.playerModal, els.videoPasswordModal].forEach((modal) => modal.addEventListener('click', (event) => {
    if (event.target !== modal) return;
    if ((pageRoute === 'add-video' && modal === els.addModal)
      || (pageRoute === 'watch' && modal === els.playerModal)
      || (pageRoute === 'unlock-video' && modal === els.videoPasswordModal)) return;
    if (modal === els.playerModal) closePlayer();
    else if (modal === els.videoPasswordModal) closeVideoPasswordModal();
    else closeModal(modal);
  }));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (pageRoute === 'watch' || pageRoute === 'unlock-video' || pageRoute === 'add-video' || pageRoute === 'login') return;
      if (!els.playerModal.classList.contains('hidden')) closePlayer();
      else if (!els.videoPasswordModal.classList.contains('hidden')) closeVideoPasswordModal();
      else if (!els.addModal.classList.contains('hidden')) closeModal(els.addModal);
      else if (!userAuthModal.classList.contains('hidden')) closeUserAuthModal();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); els.search.focus(); }
  });

  // A hidden import control is also callable by Ctrl/⌘+Shift+I; keeps the header uncluttered.
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'i') {
      event.preventDefault(); els.importFile.click();
    }
  });
  // Show / hide the password without changing password validation or unlock behaviour.
  function setupPasswordToggle(inputId, buttonId) {
    const input = document.getElementById(inputId);
    const button = document.getElementById(buttonId);
    if (!input || !button) return;

    button.addEventListener('click', () => {
      const showPassword = input.type === 'password';
      input.type = showPassword ? 'text' : 'password';
      button.textContent = showPassword ? 'Hide' : 'Show';
      button.setAttribute('aria-pressed', String(showPassword));
    });
  }

  setupPasswordToggle('videoPassword', 'toggleVideoPassword');
  setupPasswordToggle('videoUnlockPassword', 'toggleVideoUnlockPassword');

  document.getElementById('yearNow').textContent = String(new Date().getFullYear());
  document.body.dataset.activePage = pageRoute === 'home' ? 'home' : (pageRoute === 'about' ? 'about' : 'library');
  document.body.dataset.pageRoute = pageRoute;
  document.querySelectorAll('.main-nav [data-page-target]').forEach((link) => {
    const activeTarget = pageRoute === 'subjects' ? 'subjects' : (pageRoute === 'about' ? 'about' : (pageRoute === 'home' ? 'home' : 'library'));
    link.classList.toggle('active', link.dataset.pageTarget === activeTarget);
  });
  const routeTitles = {
    home: 'GNS Class Library', library: 'Library | GNS Class Library', subjects: 'Subjects | GNS Class Library',
    about: 'About | GNS Class Library', login: 'Login | GNS Class Library', 'add-video': 'Add a video | GNS Class Library',
    'main-playlist': 'Main Playlist | GNS Class Library', playlist: 'Playlist | GNS Class Library',
    watch: 'Watch Video | GNS Class Library', 'unlock-video': 'Unlock Video | GNS Class Library'
  };
  document.title = routeTitles[pageRoute] || routeTitles.home;
  applyAdminControls();
  render();

  // On phones, some operating systems display typographic UI marks as colorful
  // emoji. Force text presentation for interface symbols only. Desktop is not
  // modified; the same original characters remain untouched at wider widths.
  const mobileIconSelector = [
    '[aria-hidden="true"]',
    '.stat-icon', '.member-stat-icon', '.subject-symbol', '.subject-arrow',
    '.subject-decoration', '.chip-icon', '.list-dot', '.art-play',
    '.decor-star', '.empty-video > span', '.empty-spark',
    '.about-section-icon', '.about-rights-symbol', '.consent-icon', '.toast-check',
    '.creator-sub span', '.search-symbol', '.search-box kbd', '.icon-button > span',
    '.input-with-icon > span', '.modal-storage-note > span', '.modal-actions button > span',
    '.card-play-link > span', '.thumb-play', '.thumb-equation', '.bookmark-button',
    '.video-password-lock-icon', '.filter-chip', '.playlist-catalog-preview-overlay',
    '.playlist-toggle', '.playlist-route-back', '.playlist-eyebrow',
    '.playlist-play-icon', '.playlist-view-close', '.subject-playlists-close',
    '.plus-icon', '.download-icon', '.import-trigger', '.export-trigger', '.account-caret'
  ].join(',');

  const mobileTextPresentationSymbols = new Set([
    '🔒', '⚗', '✳', '✦', '✣', '❋', '♡', '♥', '▶', '✓', '©', 'ⓘ', '♢', '✉',
    '↗', '↘', '↑', '↓', '←', '→', '⌄', '⌕', '▤', '◈', '∑', '∫', '⌬', '✎', '●', '♙'
  ]);

  function applyMobileTextPresentation(root = document) {
    if (!window.matchMedia('(max-width: 768px)').matches) return;
    const targets = [];
    if (root.nodeType === 1 && root.matches?.(mobileIconSelector)) targets.push(root);
    if (root.querySelectorAll) targets.push(...root.querySelectorAll(mobileIconSelector));

    targets.forEach((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        const chars = Array.from(textNode.nodeValue || '');
        if (!chars.some((char) => mobileTextPresentationSymbols.has(char))) continue;
        let updated = '';
        chars.forEach((char, index) => {
          updated += char;
          const next = chars[index + 1];
          if (mobileTextPresentationSymbols.has(char) && next !== '\uFE0E' && next !== '\uFE0F') {
            updated += '\uFE0E';
          }
        });
        if (updated !== textNode.nodeValue) textNode.nodeValue = updated;
      }
    });
  }

  // Run after the first render and again when video cards / filters are rebuilt.
  applyMobileTextPresentation(document);
  const mobileIconObserver = new MutationObserver((records) => {
    if (!window.matchMedia('(max-width: 768px)').matches) return;
    records.forEach((record) => {
      if (record.type === 'characterData') {
        const iconParent = record.target.parentElement?.closest(mobileIconSelector);
        if (iconParent) applyMobileTextPresentation(iconParent);
      }
      record.addedNodes?.forEach((node) => {
        if (node.nodeType === 1 || node.nodeType === 11) applyMobileTextPresentation(node);
        else if (node.nodeType === 3 && node.parentElement) {
          const iconParent = node.parentElement.closest(mobileIconSelector);
          if (iconParent) applyMobileTextPresentation(iconParent);
        }
      });
    });
  });
  mobileIconObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  window.addEventListener('resize', () => applyMobileTextPresentation(document), { passive: true });

  initializeAdminAccess();
})();
