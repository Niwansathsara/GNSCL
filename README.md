# GNS Class Library

GNS Class Library is a multi-page class-video library. This release is configured for **one verified site administrator only**.

## Administrator access

- Permitted email: `niwansathsara76@gmail.com`
- Firebase Authentication must return this exact email as verified.
- Browser-local Firebase Auth persistence keeps the administrator session across pages and refreshes on the same browser.
- Any other signed-in Firebase account is immediately signed out.
- Visitors and non-admin accounts see the temporary maintenance page.
- Account registration has been removed from the website.

## Firebase security rules

Publish the rules in `firestore.rules` (also provided as `firestore-admin-only.rules`) in Firebase Console → Firestore Database → Rules. The website files do not publish Firestore rules automatically. The rules permit only the verified administrator to read or change the app collections.

See `FIREBASE-ADMIN-ONLY-INSTALL-SI.txt` for the Sinhala installation steps.

**Static-hosting limitation:** GitHub Pages serves the HTML/CSS/JS source files publicly. This release blocks the site UI for ordinary visitors and protects Firestore data with Admin-only rules, but it cannot make static HTML files server-private. For HTTP-level page blocking, configure a hosting access layer such as Cloudflare Access.

## Performance changes

- Non-admin visitors load the small `access-gate.js` access check, not the full library application.
- The full `app.js` is imported only after the verified administrator is detected.
- The Firestore SDK is loaded only after the administrator is confirmed.
- Firestore module preloading and public summary reads have been removed.

## Photo option

Custom Main Playlist / Playlist cover-photo upload controls and their photo compression, cache and Firestore read/write code have been removed. Normal YouTube video thumbnails remain.

## Hosting

This is a static website. Upload/replace the contents of this folder in the hosting repository. Firebase Authentication and Firestore Rules are configured separately in Firebase Console.
