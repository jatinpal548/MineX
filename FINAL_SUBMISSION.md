# MineX: final submission and demo guide

MineX is an AI-assisted governance and compliance monitoring system for coal mines. It has two apps:

- **MineX Command:** a web app for managers, at https://minex-command.vercel.app.
- **MineX:** an Android app for inspectors and field workers.

Both apps use one hosted Supabase project, which provides the Postgres database, row-level security, authentication, storage and realtime updates. The AI runs on Groq behind the MineX API, which is hosted on Vercel over HTTPS.

## What is where

| Item | Location |
|---|---|
| Web app (live) | https://minex-command.vercel.app |
| Web app source | `apps/command` (Vite, React 19, TanStack Router/Query; Hono API in `server/`, deployed as `api/index.mjs`) |
| Android app source | `apps/mobile` (Expo SDK 52, React Native 0.76) |
| **Android APK** | `E:\Minor Project - MineX\apps\mobile\android\app\build\outputs\apk\release\app-release.apk` |
| Database migrations | `supabase/migrations` 0001–0021 (all applied to the final project) |
| GitHub | https://github.com/jatinpal548/MineX (`main`) |
| Backups | `E:\MineX_Backups\` |

## Demo logins

All accounts are fictional demo accounts, with the password `Coalguard#123`.

| Role | Email | Trade |
|---|---|---|
| Mine Manager (Priya Sharma) | `manager.jayant@coalguard.demo` | Web: dashboard, assign, verify |
| Field Inspector (Ravi Kumar) | `inspector.jayant@coalguard.demo` | Android: inspections |
| Worker: Neha Singh | `worker2.jayant@coalguard.demo` | Electrical |
| Worker: Amit Verma | `worker1.jayant@coalguard.demo` | Safety & housekeeping |
| Worker: Imran Khan | `worker3.jayant@coalguard.demo` | Machinery & mechanical |
| Worker: Sunil Oraon | `worker4.jayant@coalguard.demo` | Geotechnical, environment, ventilation |

## Demo inspections (Jayant OC)

| Inspection | Failed item becomes | Category | State, for the demo |
|---|---|---|---|
| A. Electrical Safety: 11 kV Substation | HT panel interlock bypassed | Electrical → Neha | **Verified**: full loop done, before/after visible |
| B. Daily Safety Round: East Highwall | Tension crack behind bench 4 (critical) | Geotechnical | **Unassigned**: assign it live, and Sunil is recommended |
| C. Safety & PPE: Bench 3 Edge Protection | Edge barricade missing | Safety equipment → Amit | **Awaiting review**: approve it live (before/after) |
| D. Equipment & Machinery: Dumper Fleet | none, all passed | Not applicable | Normal inspection |

## Setup on demo day

1. **Phone:** install `app-release.apk`, allowing "install unknown apps". If an older MineX or MineX Field is installed, uninstall it first. Open **MineX** and sign in. No server address, Wi-Fi pairing or laptop is needed; any internet connection (Wi-Fi or mobile data) works.
2. **Laptop:** open https://minex-command.vercel.app and sign in as the manager.

The inspection history is empty, so the demo starts from a clean slate. Templates, mines, accounts, compliance records, grievances and urgent reports are kept.

**Local fallback** (only if the internet fails for the web app): run `npm run command:build`, then `npm run command:start`, and open http://localhost:8788.

## Demo script (about 10 minutes)

1. **Web, manager:** walk through the dashboard: KPIs, priority findings, risk map, action pipeline, compliance and risk signals.
2. **Web:** open action **C, "Install edge barricade along bench 3 drop"**. The Before / After panel shows the finding photo next to Amit's completion photo. Approve it in **Work proof**; the status becomes Verified.
3. **Web:** open inspection **B**. The finding is already classified Geotechnical, and **Sunil Oraon** is the recommended worker. Assign him.
4. **Phone, worker4 (Sunil):** the task is at the top of the home queue, with category, location, due date and the before photo. Submit work proof: a photo with the one-time code; GPS is automatic.
5. **Web:** the proof arrives. Review it in Before / After and approve it.
6. **Phone, inspector (Ravi):** **Start inspection**, then mark an item **Fail**. The camera opens, GPS is attached, and you can type or dictate the title (Hindi, English or Hinglish). The AI suggests the severity; submit.
7. **Web:** the new inspection and finding appear on the dashboard automatically, already categorised, with matching workers recommended.

## Configuration (variable names only; values are git-ignored)

| Where | Variables |
|---|---|
| `supabase/.env.final` (source for scripts) | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `GROQ_API_KEY` |
| Vercel project `minex-command` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `AI_PROVIDER=groq`, `TRANSCRIBE_PROVIDER=groq`, `GROQ_API_KEY` (secret) |
| `apps/mobile/.env` (public values only) | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_WEB_API_URL=https://minex-command.vercel.app` |

The Groq key and the service-role key never reach the browser or the APK. The APK is HTTPS-only, with plain HTTP disabled.

Useful commands:

- `node scripts/vercel-deploy.mjs`: redeploy the web app and API. Pushing to `main` also redeploys automatically.
- `npm run build:apk:local --workspace @coalguard/mobile`: rebuild the APK. It takes about 15 minutes.
- `node scripts/final-db-setup.mjs --apply`: set up a fresh Supabase project from scratch.
- `node scripts/seed-demo-loop.mjs`: re-apply the demo workers and the four inspections (idempotent).
- `node scripts/e2e-loop-check.mjs`: run the full loop check, which cleans up after itself.
- `node scripts/clean-inspections.mjs`: clear the inspection history again. Without `--apply` it only counts; with `--apply` it snapshots to `E:\MineX_Backups` first.

## Feature status

Verified on 15 Dec 2026 against the hosted project:

- [x] **Full loop, run end to end** with each role's own session (`node scripts/e2e-loop-check.mjs`; it cleans up after itself):
  - an inspection with a failed item and a photo with GPS is submitted;
  - the finding is categorised automatically (Machinery, mechanical);
  - the matching worker is recommended (only Imran Khan) and assigned;
  - the worker sees the task and submits work proof;
  - the manager sees the before and after evidence and approves;
  - the status shows Verified for both the manager and the worker.
- [x] All 6 demo accounts sign in.
- [x] Demo inspections classified correctly: Electrical, Geotechnical, Safety equipment. Recommendations: Sunil for B, Amit for C.
- [x] Web: dashboard sections, the Before/After panel and recommended workers checked in the browser. The live site is deployed.
- [x] AI risk (Groq `gpt-oss-120b`) and transcription (Groq `whisper-large-v3-turbo`) answer through the hosted HTTPS API.
- [x] Mobile code type-checks and lints cleanly. The APK contains only the new project and the HTTPS API (see below).

Not verified on a device (do one practice run on the phone before the demo):

- [ ] The new mobile screens on a real phone: home, section checklist, Pass/Fail/N/A switch, inline mic, automatic AI severity, worker task details.
- [ ] Real Hindi speech from a phone microphone.

## Known limitations

- **AI is advisory.** It uses Groq `openai/gpt-oss-120b`. If the AI is unreachable, the app shows a clearly labelled keyword-based estimate, and the inspector always confirms the severity.
- **Voice-to-text** uses Groq Whisper large-v3-turbo, recorded as compact 16 kHz mono audio for speed. Hindi, English and mixed speech are supported by the model. Real Hindi speech from a phone microphone has not been tested here.
- **Demo data is fictional.** Mines, people and records are labelled demo data.
- The `apps/mobile/android/` folder is generated and git-ignored. Its settings (HTTPS-only network rules and target CPU types) are re-applied by `apps/mobile/plugins/withMinexAndroid.js` on `expo prebuild`.

## Troubleshooting

| Problem | Fix |
|---|---|
| The APK won't install | Uninstall the older MineX or MineX Field first; the signing key changed. |
| Dictation says "Nothing was heard" | Hold the phone closer, speak for at least a second, then tap stop. You can always type instead. |
| AI says "keyword-based estimate" | There is no internet or Groq is unavailable. Choose the severity manually; everything else works. |
| An inspection shows "saved on phone" | There is no connection. It uploads automatically when the connection returns. |
| A web page fails to load | Refresh, or check the deployment in the Vercel dashboard (project `minex-command`). |

## Recovery

- **Git tags:** `legacy-20261214-224142` (old Next.js app), `mobile-pre-sprint-20261215`, `pre-polish-20261215`.
- **Backups:**
  - `E:\MineX_Backups\MineX_Legacy_20261214-224142`: full old project and secrets.
  - `E:\MineX_Backups\MineX_LiveData_20261215-113914`: old project data.
  - `E:\MineX_Backups\MineX_PrePolish_Inspections_20261215-173055`: the inspection records cleared before the demo, plus their photos.
