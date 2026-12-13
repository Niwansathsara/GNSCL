# GNS Class Library — Full-page multi-page website

The site uses separate HTML documents for Home, Library, Subjects, About, Login, Add Video, Main Playlist, Playlist, Watch Video, and Unlock Video.

## Full-page navigation

All route views are ordinary pages, not popup windows. The Main Playlist and Playlist pages use a full-width page layout without a modal backdrop, dialog frame, or close button. Login, Add Video, Unlock Video, and Watch Video are also standalone page layouts. The site header and back links provide navigation between pages.

## Data loading

Playlist pages wait for the first Firestore snapshot (or the `videos.json` request) before deciding whether a playlist exists. This prevents a temporary `Not Found` message from flashing while Firebase data is still loading. A lightweight skeleton is used on a cold load instead of a text loading message; a warm session cache can show lessons immediately. A real missing playlist is reported only after the video source has completed loading.

## Animation

`scroll-reveal.js` runs the same home-style scroll reveal on Home, Library, Subjects, and About. The Home hero and scroll-reveal entrance duration is 0.3 seconds, with reduced-motion support.

## Pages

| Page | File |
|---|---|
| Home | `index.html` |
| Library | `library.html` |
| Subjects | `subjects.html` |
| About | `about.html` |
| Login / Register | `login.html` |
| Add video | `add-video.html` |
| Main playlist | `main-playlist.html` |
| Lesson playlist | `playlist.html` |
| Watch video | `watch.html` |
| Unlock protected video | `unlock-video.html` |

Playlist, video, and subject identifiers are passed using URL query parameters. The Firestore video documents remain remote and are not deleted by this static-file update.

## Install

Upload the HTML, CSS, JavaScript, and logo/icon files to the root of the existing `Niwansathsara/GNSCL` GitHub repository. Keep the already-working GitHub Pages workflow. Read `INSTALL-MULTI-PAGE-SI.txt` before replacing Firebase settings or publishing Firestore Rules.

Keep your existing `firebase-config.js` when your live site uses a different Firebase project from the saved configuration in this package. `videos.json` remains as the optional static fallback when Firebase is not configured; when Firebase is configured, Firestore is the shared source of truth.


## Mobile layout and scrolling refinement

This update also polishes the Home hero tagline, changes the Home/reveal entrance to 0.3 seconds, reduces reveal staggering, and improves mobile vertical scrolling. The Playlist page now uses compact single-column video rows on phones, matching the Main Playlist list presentation. A stale body scroll lock is also cleared when the browser restores the page from its back-forward cache.

### මේ update එකේ අමතර වෙනස්කම්
- “Less searching. More understanding.” මැදට සමබර pill-style එකකින් පෙන්වයි.
- Home hero කොටසේ entrance animation එක තත්පර 0.3යි.
- Mobile scroll එකට බාධා කළ හැකි body overflow/position සැකසුම් නිවැරදි කරයි.
- Mobile Playlist එක Main Playlist එක වගේ compact list ආකාරයට පෙන්වයි.
- Browser එක Back/Forward මඟින් page එක නැවත ගෙනෙන විට ඉතිරි වූ scroll lock එක ඉවත් කරයි.


## Speed / loading improvements

- The shared video catalogue is cached in `sessionStorage` for up to 24 hours, isolated by Firebase user UID, and removed when the user signs out or changes accounts. A cached catalogue can show immediately while Firestore refreshes it in the background. The server snapshot remains authoritative.
- YouTube thumbnails use the lighter `mqdefault` size, decode asynchronously, and load lazily; only the first two visible previews are prioritised. The YouTube player iframe is still created only when a lesson is opened.
- Google Fonts stylesheets load without blocking the initial page paint. Firebase modules and video-related hosts are preconnected/preloaded.
- Admin-only member-count listeners run only on the Home page; the signed-in user's presence heartbeat still operates on other pages.
- The browser may still take time to stream the actual YouTube video depending on the viewer's internet connection and YouTube availability.

## Mobile icon appearance update

- Mobile screens now force text-style glyph presentation for interface symbols (for example the chemistry flask, lock, play, heart, arrows, stars and About-page marks) so they do not appear as colorful phone emoji.
- This update runs only at viewport widths up to 768px. Desktop/laptop icon markup and styling are not changed.
- Dynamic video cards and filter labels are also covered when they are re-rendered.


## Photo save and Library card update (14 December 2026)

- Library shows a small optional photo on each Main Playlist card; there is no single Library banner image.
- Main Playlist shows a small optional photo on each Playlist card; no large header/hero image is added.
- Each Playlist has one optional photo that is reused across every lesson thumbnail inside that Playlist; there is no large Playlist hero image.
- Photos are compressed in the browser, stored once per card/group in Firestore `catalogCovers`, and lazy-loaded only near the viewport. Confirmed photos are cached for fast page changes and refreshes.
- The Admin upload refreshes its Firebase token, writes the document, then reads the exact image back from the Firestore server before showing success. Failed writes are not cached as saved.
- The initial Library empty message remains hidden until a server-confirmed snapshot proves there are no lessons; pending writes are ignored.

See `UPDATE-REPORT-SI.txt` for Sinhala installation and troubleshooting. Keep the live `firebase-config.js`. **Important:** publish the included `firestore.rules` in Firebase Console; uploading that file to GitHub does not publish live Firestore Rules.
