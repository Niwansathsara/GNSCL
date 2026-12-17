# GNS Class Library — Admin-only Google login

This package contains the complete static website source for the GNS Class Library. Every page is gated by Firebase Google Authentication before the main application is loaded. The only allowed verified Google account is set in `firebase-config.js` and mirrored in `firestore.rules`.

## Important setup

1. Extract this ZIP and upload the contents of `GNSCL-main/` to the ROOT of the existing GitHub repository, replacing the old files.
2. In Firebase Authentication, enable the Google provider and add `gnscl.pages.dev` under **Authentication → Settings → Authorized domains**. Keep the existing `authDomain` in `firebase-config.js`.
3. In Firebase Console → Firestore Database → Rules, paste the complete `firestore.rules` file and press **Publish**. Uploading `firestore.rules` to GitHub does not publish it to Firebase.
4. Open `https://gnscl.pages.dev`, choose **Administrator login**, and sign in with the authorised Google account. Browser-local persistence keeps the session across pages.

## What this update changes

- Google sign-in only; no registration or email/password flow.
- Non-admin users see the temporary system update page and are signed out.
- The Firestore Rules restrict all app collections to the verified administrator account.
- The main app and Firestore SDK are loaded only after the admin session is restored.
- All pages share the same Firebase app instance, avoiding duplicate initialization.
- Photo-upload inputs, UI, compression code, and photo reads/writes have been removed. Existing legacy photo documents are left untouched but are not accessible from the client.
- The Library waits for a fresh server-confirmed Firestore result before showing an empty state; connection and invalid-record problems are shown separately.
- YouTube thumbnails are lazy-loaded and asynchronously decoded.

## Security note

Static HTML/JavaScript on GitHub Pages or Cloudflare Pages cannot be hidden from someone who inspects the source. The browser-side gate controls the visible experience, while the Firestore Rules enforce database access. For a strict server-level block on every page request, configure a Cloudflare Access policy for the site as a separate hosting setting.

See `ADMIN-ONLY-FIREBASE-SETUP-SI.txt` for the Sinhala setup steps and `UPDATE-REPORT-ADMIN-ONLY-SI.txt` for the change summary.
