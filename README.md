# GNS Class Library — Multi-page Website

This package separates the former popup windows into independent HTML pages while retaining the GNS Class Library visual design and Firebase-powered library flow.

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

Playlist, video, and subject identifiers are passed using URL query parameters. Return navigation is kept in session storage so closing the player or upload form returns to the page the visitor came from.

## Animation

`scroll-reveal.js` attaches the reveal observer to the home, library, subjects and about content. The CSS animation duration is 0.42 seconds, with a short stagger. The reduced-motion preference disables animation.

## Install

Upload the HTML, CSS, JavaScript and logo/icon files to the root of the existing `Niwansathsara/GNSCL` GitHub repository. Keep the already-working GitHub Pages workflow. Read `INSTALL-MULTI-PAGE-SI.txt` before replacing Firebase settings or publishing Firestore Rules.

The Firestore video documents are stored remotely and are not removed by this static-file update. `videos.json` is intentionally not included, so an existing public JSON catalogue cannot be overwritten by an empty file. Keep your existing `firebase-config.js` if your live site uses a different Firebase project from the saved `gnscl-1291a` configuration in this package.
