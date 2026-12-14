# MineX Field inspection rollout

1. Check migration history on the target database. Apply the prerequisites through 0018 and then `supabase/migrations/0019_field_inspection_workflow.sql`. This adds the Coal Mine Operational Safety Round template, evidence validation, the Work Proof capture metadata RPC, and Realtime publication for proof attempts. It keeps existing accounts, templates, and records.
2. Deploy Command Center with the same Supabase project. For dictation, configure `TRANSCRIBE_PROVIDER=openai` and `TRANSCRIBE_API_KEY` on the web server. `TRANSCRIBE_MODEL` optionally overrides `gpt-transcribe`. Set `EXPO_PUBLIC_WEB_API_URL` to the HTTPS Command Center base URL when building the mobile app. The provider key belongs only on the web server.
3. Build the preview APK with the existing Expo/EAS profile or an approved Android signing configuration. Open the template list once while online so the app can start new inspections offline from its cache.

The new template has 12 categories. A follow-up becomes required when its parent check fails. A failed check needs a real photo or a reason explaining why photography was unsafe or prohibited. The backend validates these requirements before confirming submission.

Camera evidence captures location automatically when the device can obtain a fresh fix. Imported media does not inherit the device’s current coordinates. GPS denial or unavailability does not block attaching evidence. Dictation needs service connectivity and retains manual entry when unavailable. Review the transcript for mining terminology before submitting it.

Have the site safety lead validate the template against the mine’s approved plans, procedures, and applicable rules. Start with the [DGMS Coal Mines Regulations, 2017](https://www.dgms.gov.in/writereaddata/UploadFile/CoalMinesRegulation2017.pdf).
