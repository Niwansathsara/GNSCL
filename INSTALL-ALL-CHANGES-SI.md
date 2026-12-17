# GNS Class Library — Admin-only installation

මෙම version එක Admin account එකකට පමණක් site access ලබා දෙයි.

**Admin email:** `niwansathsara76@gmail.com`

## Website upload

ZIP එක extract කර එහි files සියල්ල GitHub repository එකේ තිබෙන files replace කර upload කරන්න. `access-gate.js` ගොනුවත් upload විය යුතුයි.

## Firebase setup

1. Firebase Console → Authentication → Users තුළ Admin account එක තිබෙන බව බලන්න.
2. Admin account එක Email/Password භාවිත කරනවා නම් email verification සම්පූර්ණ කරන්න. Google sign-in භාවිත කරනවා නම් නිවැරදි Google email එකෙන් sign in වන්න.
3. Firestore Database → Rules වෙත ගොස් මෙම package එකේ `firestore.rules` file එකේ සම්පූර්ණ code එක paste කර Publish කරන්න.
4. Firebase Authentication → Settings → Authorized domains තුළ ඔබේ hosting domain එක තිබෙන බව තහවුරු කරන්න.

**Rules publish කිරීම අනිවාර්යයි:** GitHub Pages වෙත files upload කිරීමෙන් Firestore Rules වෙනස් නොවේ.

## Result

- Register/Create account option ඉවත් කර ඇත.
- `niwansathsara76@gmail.com` යන verified email එක පමණක් site එක භාවිත කළ හැක.
- වෙනත් signed-in accounts වහාම sign out වේ.
- සාමාන්‍ය visitorsලාට “Website is temporarily unavailable due to a system update.” පෙන්වයි.
- Admin session එක browser එකේ persist වන නිසා page එකෙන් page එකට නැවත login අවශ්‍ය නැත.
- Non-admin visitorsලාට full app JavaScript හෝ Firestore SDK load නොවේ.
- Main Playlist / Playlist custom photo upload option ඉවත් කර ඇත; YouTube thumbnails පවතී.

## Hosting security සටහන

GitHub Pages වැනි static hosting එකක HTML/CSS/JS files server-side private කළ නොහැක. මෙම package එක browser UI access block කර Firestore data Admin-only කරයි. HTML files පවා HTTP මට්ටමින් අවහිර කිරීමට Cloudflare Access වැනි hosting-level authentication එකක් වෙනම සකස් කළ යුතුය.


Login fix: `login.html` දැන් වෙනම lightweight `admin-login.js` භාවිත කරයි. Google login එකේදී account chooser එක පෙන්වයි; Email/Password account එකේ email verification අවශ්‍ය නම් verification email එකක් යවයි. වැරදි credentials, missing account, disabled provider සහ unauthorized domain සඳහා පැහැදිලි දෝෂ පණිවිඩ පෙන්වයි.
