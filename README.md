# MWA Tri Coach

A triathlon training and coaching web app (installable on iPad from Safari: Share, then Add to Home Screen).

- Accounts for athletes and coaches; coaches add athletes with one-time invite codes.
- Calendar with planned swim, bike, run, brick and strength workouts, structured steps with targets as % of FTP, threshold pace, or LTHR, and planned TSS.
- Upload .fit (including multisport/triathlon files), .gpx and .tcx. Computes normalized power, IF and TSS (power, then pace, then HR), and matches each upload to that day's planned workout.
- Activity detail with HR, power, speed and elevation charts, laps, RPE, notes and coach/athlete comments.
- Fitness chart (CTL, ATL, TSB) with planned load ahead, weekly totals.

## Where data lives

With `src/config.js` empty, accounts and data are stored on the device (IndexedDB). Settings has a backup download and restore.
To share data between devices and coach athletes on their own phones, create a free Supabase project, run `supabase/schema.sql` in its SQL editor, and put the project URL and anon key in `src/config.js`.

## Develop

```
npm install
npm run dev
npm test
```

Pushing to `main` builds and deploys to GitHub Pages (Settings > Pages > Source: GitHub Actions).
