# MWA Tri Coach

A triathlon training and coaching web app (installable on iPad from Safari: Share, then Add to Home Screen).

- Accounts for athletes and coaches; coaches add athletes with one-time invite codes.
- Calendar with planned swim, bike, run, brick and strength workouts, structured steps with targets as % of FTP, threshold pace, or LTHR, and planned TSS.
- Upload .fit (including multisport/triathlon files), .gpx and .tcx. Computes normalized power, IF and TSS (power, then pace, then HR), and matches each upload to that day's planned workout.
- Activity detail with HR, power, speed and elevation charts, laps, RPE, notes and coach/athlete comments.
- Fitness chart (CTL, ATL, TSB) with planned load ahead, weekly totals.

## Where data lives

All accounts and data are saved online in a free Firebase Realtime Database (project `tri-coach-5bc14`), so every device sees the same data with nothing to set up. The app talks to its REST API (`src/firebase.js`); the database rules open only `/tri`, to anyone, which is fine for this personal test app but means nothing private should go in. Saves are guarded by Firebase's ETag, so two devices can't overwrite each other. A GitHub Action copies the data into `data/db.json` every day (`.github/workflows/backup-data.yml`).

## Develop

```
npm install
npm run dev
npm test
```

Pushing to `main` builds and deploys to GitHub Pages (Settings > Pages > Source: GitHub Actions).
