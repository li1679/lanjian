import { writeFile } from 'node:fs/promises';

// A single swallow: a dry leading stroke, a folded wing, a forked brush tip.
// The same paths drive Android adaptive, themed and web variants.
const ink = '#171A1D';
const parts = [
  ['#A9AAAB', 'M13 32Q32 32 48 41L52 52Q40 40 13 32Z'],
  ['#74777A', 'M18 29Q44 34 54 44L49 51Q37 38 18 29Z'],
  ['#424649', 'M20 31Q39 36 49 46L47 54Q43 43 20 31Z'],
  [ink, 'M13 22Q30 26 47 32L44 30Q58 35 64 43C67 41 70 38.5 74 38Q79 37 82 41L90 42L81 45C78 49 72 54 64 57Q70 53 72 49C59 60 46 65 34 70Q29 72 16 81Q31 66 43 59C50 52 49 45 42 39L45 40Q39 34 29 30L34 31L22 26L26 27Z'],
  ['#42464B', 'M11 23Q33 28 45 36Q35 31 11 23Z'],
  [ink, 'M52 53Q44 61 13 65Q21 66 31 64L26 65Q44 63 53 60Z'],
  ['#56595C', 'M12 69Q22 67 31 64L19 66Z'],
  [ink, 'M50 57Q30 67 12 84Q32 68 52 60Z'],
  [ink, 'M78 49C77 64 68 78 52 90Q63 77 64 70L60 77Q64 68 62.5 60Q70 57 78 49Z'],
  ['#525457', 'M61 61C63 68 59 76 55 83Q62 77 65 63Z'],
  ['#85898B', 'M58 63Q60 71 53 79Q62 72 61 62Z'],
  ['#34383B', 'M41 28Q60 36 65 47Q60 38 41 28Z'],
  ['#282B2D', 'M74 67Q68 78 55 87Q68 76 74 67Z'],
  [ink, 'M32.7 24.3Q31.3 22.9 33.3 22.1Q35.6 21.6 35.5 23.1Q35.3 25.3 32.7 24.3Z'],
  ['#6A6D71', 'M28 21Q27 19.4 28.5 19.6Q29.5 20.8 28 21Z'],
];
const res = new URL('../android/app/src/main/res/', import.meta.url);
const mark = parts.map(([color, path]) => `    <path fill="${color}" d="${path}"/>`).join('\n');
const paper = '#FAFBFC';
const vector = mono => `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
  <group android:pivotX="54" android:pivotY="54" android:scaleX=".70" android:scaleY=".70" android:translateX="1">
${parts.map(([color, path]) => `    <path android:fillColor="${mono ? '#FFFFFF' : color}" android:pathData="${path}"/>`).join('\n')}
  </group>
</vector>
`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
  <rect width="108" height="108" rx="25" fill="${paper}"/>
  <rect x=".5" y=".5" width="107" height="107" rx="24.5" fill="none" stroke="#121920" stroke-opacity=".06"/>
  <g transform="translate(1 0)">
${mark}
  </g>
</svg>
`;
await writeFile(new URL('drawable/ic_launcher_foreground.xml', res), vector(false));
await writeFile(new URL('drawable/ic_launcher_monochrome.xml', res), vector(true));
await writeFile(new URL('values/ic_launcher_background.xml', res), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${paper}</color>
</resources>
`);
await writeFile(new URL('../app/public/brand/lanjian.svg', import.meta.url), svg);
await writeFile(new URL('../app/public/brand/mark.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 17 83 75">\n${mark}\n</svg>\n`);
