# GNS Class Library — Full-page multi-page website

The site uses separate HTML documents for Home, Library, Subjects, About, Login, Add Video, Main Playlist, Playlist, Watch Video, and Unlock Video.

## Full-page navigation

All route views are ordinary pages, not popup windows. The Main Playlist and Playlist pages use a full-width page layout without a modal backdrop, dialog frame, or close button. Login, Add Video, Unlock Video, and Watch Video are also standalone page layouts. The site header and back links provide navigation between pages.

## Data loading

Playlist pages wait for the first Firestore snapshot (or the `videos.json` request) before deciding whether a playlist exists. This prevents a temporary `Not Found` message from flashing while Firebase data is still loading. The Loading indicator is delayed by 900 ms, so it does not flash during a normal fast load. A real missing playlist is reported only after the video source has completed loading.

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

Keep your existing `firebase-config.js` when your live site uses a different Firebase project from the saved configuration in this package. `videos.json` is intentionally not included, so an existing public JSON catalogue cannot be overwritten by an empty file.


## Mobile layout and scrolling refinement

This update also polishes the Home hero tagline, changes the Home/reveal entrance to 0.3 seconds, reduces reveal staggering, and improves mobile vertical scrolling. The Playlist page now uses compact single-column video rows on phones, matching the Main Playlist list presentation. A stale body scroll lock is also cleared when the browser restores the page from its back-forward cache.

### මේ update එකේ අමතර වෙනස්කම්
- “Less searching. More understanding.” මැදට සමබර pill-style එකකින් පෙන්වයි.
- Home hero කොටසේ entrance animation එක තත්පර 0.3යි.
- Mobile scroll එකට බාධා කළ හැකි body overflow/position සැකසුම් නිවැරදි කරයි.
- Mobile Playlist එක Main Playlist එක වගේ compact list ආකාරයට පෙන්වයි.
- Browser එක Back/Forward මඟින් page එක නැවත ගෙනෙන විට ඉතිරි වූ scroll lock එක ඉවත් කරයි.


## Speed / loading improvements

- The shared video catalogue is cached in `sessionStorage` for up to 30 minutes, isolated by Firebase user UID, and removed when the user signs out or changes accounts. A cached catalogue can show immediately while Firestore refreshes it in the background. The server snapshot remains authoritative.
- YouTube thumbnails use the lighter `mqdefault` size, decode asynchronously, and load lazily; only the first two visible previews are prioritised. The YouTube player iframe is still created only when a lesson is opened.
- Google Fonts stylesheets load without blocking the initial page paint. Firebase modules and video-related hosts are preconnected/preloaded.
- Admin-only member-count listeners run only on the Home page; the signed-in user's presence heartbeat still operates on other pages.
- The browser may still take time to stream the actual YouTube video depending on the viewer's internet connection and YouTube availability.

## Mobile icon appearance update

- Mobile screens now force text-style glyph presentation for interface symbols (for example the chemistry flask, lock, play, heart, arrows, stars and About-page marks) so they do not appear as colorful phone emoji.
- This update runs only at viewport widths up to 768px. Desktop/laptop icon markup and styling are not changed.
- Dynamic video cards and filter labels are also covered when they are re-rendered.


## In-site playback and link privacy (important)
The player now opens lessons inside the GNS Class Library page, removes the visible “Open on YouTube” link, and sandbox-restricts the embedded player from opening popups or navigating the top-level page where supported. Invalid/non-YouTube video records no longer open an external tab.

**This does not make a YouTube-hosted video private or make its source impossible to obtain.** The video remains hosted and streamed by YouTube; its embed identifier and network requests can still be inspected by a technically capable viewer, and YouTube branding/player actions may still appear inside the frame. Browser-only code cannot reliably prevent recording, screen capture, or extraction of a publicly embeddable video. To achieve genuinely site-controlled access, the original video files must be migrated from YouTube to private video hosting with authenticated/signed playback (for example, a properly configured private streaming service). This ZIP does not perform that migration or upload any video files.

The Home / Library / Subjects / About navigation now switches views in the current document rather than reloading it. Firebase local persistence is explicitly enabled, and a session-only account-label cache prevents the account area from briefly reverting to “Login / Register” on auxiliary full-page routes. The cached label is visual only; Firestore access and Admin controls still depend on Firebase's verified live auth state.


## Optional cover photos
See `COVER-PHOTO-SETUP-SI.txt` for the optional video, Main Playlist and Playlist cover photo fields and the required Firestore Rules update.
