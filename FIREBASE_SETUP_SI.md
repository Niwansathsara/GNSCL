# GNS Class Library — Firebase Admin-only සැකසීම

මෙම update එකෙන් website access සහ Firestore data access දෙකම `niwansathsara76@gmail.com` යන verified Admin email එකට පමණක් සීමා කර ඇත.

## අනිවාර්ය පියවර

1. [Firebase Console](https://console.firebase.google.com/) වෙත ගොස් `gnscl-1291a` project එක තෝරන්න.
2. **Firestore Database → Rules** වෙත යන්න.
3. ZIP එකේ ඇති `firestore.rules` file එකේ සම්පූර්ණ code එක paste කර **Publish** කරන්න.
4. GitHub Pages/hosting වෙත ZIP එකේ website files upload කර deploy කරන්න.
5. Website එක hard refresh කර verified Admin email එකෙන් Login වන්න.

**සටහන:** GitHub වෙත `firestore.rules` upload කිරීමෙන් Firebase Security Rules publish නොවේ. Firebase Console තුළ වෙනම Publish කළ යුතුය.

Firebase project ID සහ `firebase-config.js` values වෙනස් නොකරන්න. `authDomain` එකත් දැනට project එකේ ඇති අගයම තබන්න.

## Hosting security සීමාව

GitHub Pages වැනි static hosting එකක HTML/CSS/JS files server-side private කරන්නේ නැහැ. මෙම package එක සාමාන්‍ය visitorsලාට maintenance screen එක පෙන්වා app එක load නොකරන අතර Firestore දත්ත Rules මගින් Admin-only කරයි. HTML files මට්ටමින්ම server-side access restriction අවශ්‍ය නම් Cloudflare Access වැනි hosting-level login gate එකක් වෙනම configure කළ යුතුය.
