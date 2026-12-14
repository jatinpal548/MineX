# Work Dispatch

## Field roles and trade-qualified assignment

Apply `0014_field_rbac.sql` after `0013_dispatch_push.sql`. It adds a trade catalog, role restrictions, attendance controls and urgent-report acknowledgement. Use the updated Field app and Command web code with this migration.

To provision the two Jayant demo workers on another MineX environment, run `node supabase/seed/demo-seed.mjs --trade-workers` from the repository root. This provisions only Electrical and Mechanical worker logins. New passwords are printed once, and existing passwords are kept.

As Manager, open a submitted inspection, select a finding and confirm its required trade. Worker qualifications can be edited in the same panel. Select or drop the finding on a matching worker, enter any work instructions and confirm. The worker list checks the current shift, qualification expiry, availability and workload.

## Enable the database changes

Apply `0011_work_dispatch.sql` if it is missing, then apply `0012_dispatch_operations.sql` and `0013_dispatch_push.sql` in order. In the Supabase SQL Editor, run each complete file from its own tab with no text selected. The migrations enable RLS on their new tables. If the editor offers to add RLS automatically, run the original SQL as written.

## Run expiration alerts and phone push

1. Set a strong random value as the `DISPATCH_CRON_SECRET` Edge Function secret.
2. Deploy `dispatch-maintenance` with the Supabase CLI. This function authenticates the scheduler through its `x-dispatch-secret` header. The function's `verify_jwt = false` setting is in `supabase/config.toml`.
3. In Supabase Cron, make a job with a one-minute schedule (`* * * * *`). Use HTTP POST to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/dispatch-maintenance` with the same `x-dispatch-secret` header and an empty JSON body. Keep the secret in Supabase Vault if configuring the schedule with SQL.
4. In Firebase, add an Android app for `ai.coalguard.field`. Set `GOOGLE_SERVICES_JSON` to the Firebase client config file using an EAS file variable in the preview environment. Upload the FCM V1 service account key under the Android push credentials for the **MineX Field** EAS project. Keep the service account key out of the app and repository.
5. Build from `apps/mobile` with `npx eas-cli@latest build --platform android --profile preview`. Install the new APK on a physical phone. Sign in as a worker and grant notification permission. If Expo enhanced push security is enabled for the project, add its access token to the Edge Function secrets as `EXPO_ACCESS_TOKEN`.

The scheduled job closes expired rounds and notifies the dispatcher in Command Center. It also hands queued push messages to Expo. Workers may still use the Actions tab to pick up offers while push is being configured.

## Demo the flow

1. Sign in as the demo mine manager and go to **Work Dispatch**. Open an unassigned corrective action. Expand **Matching rules and worker roster** to set a required skill, shift, and short timeout. A blank skill and **Any shift** keep the offer open to available workers in that mine.
2. Use **Offer to available workers**, or use the existing assignment flow and pick an unavailable worker to trigger fallback. For a skill-filtered demo, add the same skill to both workers in the roster first. Day shift is 06:00–18:00 IST and night shift is 18:00–06:00 IST.
3. From one worker account, open **Actions** and decline the offer. From the other account, accept it. The dispatch history records both responses and the action receives a single assignee.
4. To demo escalation, let a separate offer expire. The dispatcher sees the expired round and can re-offer it when matching workers are available. A worker who already declined the action is skipped by the board's re-offer button.
5. Open the action on Field, add repair photos under **After · repair evidence**, and submit for verification. Command Center shows the original observation evidence next to the repair evidence.


## One-Time Work Proof demo

Apply the work-proof migrations through `0018_work_proof_policy_execute.sql` to the demo database, then run `node supabase/seed/demo-seed.mjs --work-proof` from the repository root. The command adds one simulated submission to **Jayant OC (Demo)** and preserves its review decision on reruns.

Sign in to Command Center as `manager.jayant@coalguard.demo`. Under **Corrective Actions**, open **[Demo] Verify the walkway barricade repair**. Compare the code on the training image with the submitted code and mark both checklist items. Approve with the matching code and two passes, or request new proof or rework with a reason.


After recording a decision, choose **Practice review again** to reuse the same proof and checklist without changing the recorded decision or requiring another seed run.
