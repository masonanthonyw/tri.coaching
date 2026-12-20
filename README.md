# MWA Tri Coach

A triathlon training and coaching web app (installable on iPad from Safari: Share, then Add to Home Screen).

- Accounts for athletes and coaches; coaches add athletes with one-time invite codes.
- Calendar with planned swim, bike, run, brick and strength workouts, structured steps with targets as % of FTP, threshold pace, or LTHR, and planned TSS.
- Upload .fit (including multisport/triathlon files), .gpx and .tcx. Computes normalized power, IF and TSS (power, then pace, then HR), and matches each upload to that day's planned workout.
- Activity detail with HR, power, speed and elevation charts, laps, RPE, notes and coach/athlete comments.
- Fitness chart (CTL, ATL, TSB) with planned load ahead, weekly totals.

## Where data lives

All accounts and data are saved in `data/db.json` in this repo, through the GitHub API. Each device pastes a fine-grained token (this repo only, Contents: Read and write) once; it is kept in that browser's storage only. Every save is a commit, so the history is in git. Saving data does not redeploy the site. The repo is public, so keep personal details out.

## Develop

```
npm install
npm run dev
npm test
```

Pushing to `main` builds and deploys to GitHub Pages (Settings > Pages > Source: GitHub Actions).
