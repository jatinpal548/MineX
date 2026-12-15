# MineX: final submission and demo guide

MineX is an AI-assisted governance and compliance monitoring system for coal mines. It has two apps:

- **MineX Command:** a web app for managers, at `apps/command`.
- **MineX:** an Android app for inspectors and field workers, at `apps/mobile`.

Both apps use one hosted Supabase project, which provides the Postgres database, row-level security, authentication, storage and realtime updates.

## What is where

| Item | Location |
|---|---|
| Web app (v2) | `apps/command` (Vite, React 19, TanStack Router/Query, Hono API) |
| Android app | `apps/mobile` (Expo SDK 52, React Native 0.76) |
| Android APK | `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` |
| Database migrations | `supabase/migrations` 0001–0021 (all applied to the final project) |
| Demo data | `supabase/seed/seed.sql` (reference data) and `supabase/seed/final/demo.sql` (demo records) |
| One-command database setup | `node scripts/final-db-setup.mjs --apply` |
| Legacy web app (Next.js) | Removed from the project; preserved in git tag `legacy-20261214-224142` and in `E:\MineX_Backups\` |
| Backups | `E:\MineX_Backups\` (legacy code backup, live data export from 15 Dec 2026) |

## Demo logins

All demo accounts use the password `Coalguard#123`. These are fictional demo accounts.

| Role | Email | Use |
|---|---|---|
| Mine Manager | `manager.jayant@coalguard.demo` | Web: dashboard, assign, verify, reports |
| Field Inspector | `inspector.jayant@coalguard.demo` | Android: inspections. Web: own work |
| Worker (general safety, mechanical) | `worker1.jayant@coalguard.demo` | Android: tasks and work proof |
| Worker (electrical) | `worker2.jayant@coalguard.demo` | Android: tasks and work proof |

Other supporting accounts: `maintenance`, `safety`, `hr` and `contractor`, each `.jayant@coalguard.demo`.

## Live deployment (recommended for the demo)

- **Web app (HTTPS):** https://minex-command.vercel.app. It serves the same app and the AI API (`/api/ai/*`) on Vercel.
- **Phone AI server:** in the app, open **Profile → AI server**, enter `https://minex-command.vercel.app` and tap **Save and test**. AI analysis and voice-to-text then work on any network over HTTPS, with no laptop server needed.
- **Redeploy after changes:** `node scripts/vercel-deploy.mjs`. It needs `npx vercel login` once and reads values from `supabase/.env.final`.

## Start the demo locally (fallback)

You need Node 20+ and this PC on the same Wi-Fi as the phone.

```powershell
cd "E:\Minor Project - MineX"
npm run command:build
npm run command:start
```

- **Web app:** http://localhost:8788. One server provides both the web app and the AI API.
- **Phone:** the APK calls the AI API at `http://192.168.0.3:8788`, this PC's Wi-Fi address. If that address changes, see Troubleshooting.
- **Stop:** press `Ctrl+C` in that window.

For development with hot reload, use `npm run web` (same as `npm run command`) and open http://localhost:5173.

**Install the APK:** copy `app-release.apk` to the phone, open it and allow "install unknown apps". The app is called **MineX**.

## Demo script (about 10 minutes)

1. **Web, manager:** open the dashboard. It shows the open findings, the critical highwall crack, one action awaiting verification, one overdue action and one urgent near-miss report.
2. **Phone, inspector:** sign in, start an inspection, pick a template and answer the checklist.
   - Mark an item **Fail**. The evidence screen opens: take a photo (GPS is recorded automatically) and add a remark, typed or dictated.
3. Submit the inspection. The phone confirms it is saved on the server. The web dashboard and inspection list update without a refresh.
4. **Web:** open the new finding. The AI risk classification and recommendations are shown, and a person still decides.
5. Open the critical action **"Stabilise East highwall bench 4"** and assign it to an eligible worker. Only workers with the matching skill are offered.
6. **Phone, worker:** the task appears. Submit work proof: a photo with the one-time code and GPS.
7. **Web:** open **"Restore HT panel 2 interlock"** (already submitted) and approve it, or ask for rework. The status updates in both apps and notifications are created.
8. **Web, Reports:** export the CSV.

## Configuration

These variable names are needed. The values are in git-ignored files and must never be committed.

| File | Variables |
|---|---|
| `supabase/.env.final` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GROQ_API_KEY` |
| `apps/command/.env.local` (generated) | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `AI_PROVIDER=groq`, `GROQ_API_KEY`, `TRANSCRIBE_PROVIDER=groq`, `ALLOWED_ORIGINS` |
| `apps/mobile/.env` (generated, public values only) | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_WEB_API_URL` |

The service-role key and the Groq key are used only on the server. They are never sent to the browser or the phone.

## Feature checklist

**Verified** (on the final hosted project, 15 Dec 2026):

- [x] All 21 migrations applied in order to a fresh project; demo data and demo photos loaded.
- [x] Public sign-up disabled; storage buckets private; manager and inspector demo logins work.
- [x] Web manager dashboard counts match the database (5 open findings, 1 critical, 1 awaiting verification, 1 overdue, 1 urgent report).
- [x] Evidence and work-proof photos load from private storage through signed links.
- [x] Real AI risk classification through the API (Groq `openai/gpt-oss-120b`).
- [x] Speech-to-text through the API (Groq Whisper): English exact; Hinglish test clip transcribed recognisably.
- [x] Production web build and server (`npm run command:build`, `npm run command:start`); API reachable on the LAN address.
- [x] APK builds locally. It contains only the new project URL and no service-role key, and targets arm64-v8a and x86_64.
- [x] APK installs and opens to the sign-in screen on the Android emulator.
- [x] Mobile type check passes; web unit tests pass.

**Not yet verified on a device** (test on the phone before the demo):

- [ ] Inspector sign-in in the APK, inspection submission, evidence photo with GPS, and offline queue.
- [ ] Worker task and work-proof submission from the phone; manager approval reflected in the app.
- [ ] Real Hindi speech, recorded from the phone microphone.
- [ ] Phone reaching the AI server across Windows Firewall.

## Known limitations

- **Demo data is fictional.** The demo photos are labelled "SIMULATED FIELD EVIDENCE". The seeded findings carry a "demo dataset" photo exception, because simulated photos do not count as real evidence.
- **AI is advisory.** It uses the Groq `openai/gpt-oss-120b` model. If Groq is unreachable, the app falls back to a keyword check that is clearly labelled as simulated. A person always makes the decision.
- **Voice-to-text** uses Groq Whisper large-v3, which supports Hindi, English and mixed speech. English was verified end to end; Hindi follows the provider's support.
- **AI features on the phone** need the PC's API server on the same Wi-Fi. Plain HTTP is allowed for that one purpose. Inspections and sync go straight to Supabase over HTTPS and do not depend on it.
- The `apps/mobile/android/` folder is generated and git-ignored. If it is regenerated (`expo prebuild`), re-apply the app label "MineX" and `android:usesCleartextTraffic="true"`.

## Troubleshooting

| Problem | Fix |
|---|---|
| Phone cannot use AI or dictation | The PC and phone must be on the same Wi-Fi, and the server must be started with `npm run command:start`. Check the PC's IP with `ipconfig`. If it changed, set `EXPO_PUBLIC_WEB_API_URL` in `apps/mobile/.env` and rebuild with `npm run build:apk:local --workspace @coalguard/mobile`. |
| Web page is blank or login fails | Check that `apps/command/.env.local` exists. Regenerate it with `node scripts/final-db-setup.mjs --apply`; it is safe to re-run. |
| Inspection shows "Saved on phone" | There is no internet. It uploads automatically when the connection returns; the sync banner shows the state. |
| Demo data needs a reset | `supabase/seed/final/demo.sql` is re-runnable. Records it created and that were since changed are not reverted. |

## Recovery

- **Git:** branch `rebuild/web-v2`, legacy tag `legacy-20261214-224142`, mobile checkpoint tag `mobile-pre-sprint-20261215`.
- **Backups:** `E:\MineX_Backups\`.
- **Database:** to rebuild a fresh project from scratch, create a new Supabase project, fill in `supabase/.env.final`, then run `node scripts/final-db-setup.mjs --apply`.
