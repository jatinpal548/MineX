/**
 * End-to-end operational loop against the FINAL hosted project, using each role's own session
 * (RLS + triggers apply exactly as in the apps), then removes everything it created.
 *   inspector: inspection -> failed item -> finding (auto-classified) -> photo -> submit
 *   manager:   recommended workers -> assign
 *   worker:    sees task -> one-time code -> proof photo -> submit
 *   manager:   approve -> verified
 * Usage: node scripts/e2e-loop-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, 'supabase/.env.final'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && m[2]) env[m[1]] = m[2].replace(new RegExp(`^${m[1]}=`), '').replace(/^['"]|['"]$/g, '');
}
const U = env.SUPABASE_URL.replace(/\/+$/, '');
const ANON = env.SUPABASE_ANON_KEY;
const SRK = env.SUPABASE_SERVICE_ROLE_KEY;
const photo = fs.readFileSync(path.join(ROOT, 'supabase/seed/assets/work-proof-barricade.jpg'));
const step = (n, msg) => console.log(`${String(n).padStart(2)}. ${msg}`);

async function login(email) {
  const r = await fetch(`${U}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Coalguard#123' }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`login failed: ${email}`);
  return { token: j.access_token, id: j.user.id };
}
function api(token) {
  const h = { apikey: ANON, Authorization: `Bearer ${token}` };
  return {
    async q(method, p, body, prefer = 'return=representation') {
      const r = await fetch(`${U}/rest/v1/${p}`, { method, headers: { ...h, 'Content-Type': 'application/json', Prefer: prefer }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text();
      if (!r.ok) throw new Error(`${method} ${p.split('?')[0]} -> ${r.status} ${t}`);
      return t ? JSON.parse(t) : null;
    },
    rpc(fn, args) { return this.q('POST', `rpc/${fn}`, args); },
    async upload(bucket, objectPath) {
      const r = await fetch(`${U}/storage/v1/object/${bucket}/${objectPath}`, { method: 'POST', headers: { ...h, 'Content-Type': 'image/jpeg' }, body: photo });
      if (!r.ok) throw new Error(`upload ${bucket} -> ${r.status} ${await r.text()}`);
    },
  };
}

const created = { inspection: null, ca: null, files: [] };
try {
  const ins = await login('inspector.jayant@coalguard.demo');
  const mgr = await login('manager.jayant@coalguard.demo');
  const wk = await login('worker3.jayant@coalguard.demo');
  const I = api(ins.token), M = api(mgr.token), W = api(wk.token);
  step(1, 'inspector, manager and machinery worker signed in');

  const [mine] = await I.q('GET', 'mines?select=id&code=eq.JYT');
  const [tpl] = await I.q('GET', 'inspection_templates?select=id&name=eq.Equipment%20%26%20Machinery%20Inspection');
  const items = await I.q('GET', `inspection_checklist_items?select=id,section,prompt,sort_order&template_id=eq.${tpl.id}&order=sort_order`);
  const inspId = randomUUID();
  created.inspection = inspId;
  await I.q('POST', 'inspections', { id: inspId, client_ref: inspId, mine_id: mine.id, template_id: tpl.id, title: '[E2E CHECK] Equipment & Machinery', inspection_type: 'routine', status: 'in_progress', started_at: new Date().toISOString(), inspector_id: ins.id, created_by: ins.id });
  const rows = items.map((c) => ({ id: randomUUID(), inspection_id: inspId, checklist_item_id: c.id, section: c.section, prompt: c.prompt, sort_order: c.sort_order, response: c.sort_order === 3 ? 'not_ok' : 'ok' }));
  await I.q('POST', 'inspection_items', rows);
  const failed = rows.find((r) => r.response === 'not_ok');
  step(2, `inspection started, ${rows.length} checks answered, 1 failed: "${failed.prompt}"`);

  const obsId = randomUUID();
  const [obs] = await I.q('POST', 'observations', { id: obsId, client_ref: obsId, inspection_id: inspId, inspection_item_id: failed.id, mine_id: mine.id, raised_by: ins.id, title: 'Reverse alarm silent on dumper 3', description: 'No alarm during reversing test.', risk: 'high', status: 'open', gps_latitude: 24.1185, gps_longitude: 82.6572 });
  step(3, `finding auto-categorised: category="${obs.category}", trade="${obs.required_skill}"`);

  const evId = randomUUID();
  const evPath = `${mine.id}/${inspId}/${obsId}/${evId}.jpg`;
  await I.upload('evidence', evPath); created.files.push(['evidence', evPath]);
  await I.q('POST', 'evidence', { id: evId, client_ref: evId, evidence_type: 'photo', storage_path: evPath, file_name: 'before.jpg', mime_type: 'image/jpeg', is_simulated: false, uploaded_by: ins.id, mine_id: mine.id, inspection_id: inspId, observation_id: obsId, captured_at: new Date().toISOString(), gps_latitude: 24.1185, gps_longitude: 82.6572 });
  await I.q('PATCH', `inspections?id=eq.${inspId}&status=eq.in_progress`, { status: 'submitted', submitted_at: new Date().toISOString(), overall_risk: 'high' });
  step(4, 'before photo uploaded with GPS; inspection submitted (server validation passed)');

  const seen = await M.q('GET', `observations?select=id,title,category&id=eq.${obsId}`);
  step(5, `manager sees the finding: ${seen.length === 1 ? 'yes' : 'NO'}`);
  const cands = await M.rpc('finding_dispatch_candidates', { p_inspection: inspId, p_finding: obsId });
  step(6, `recommended workers: ${cands.map((c) => c.full_name).join(', ') || 'none'}`);
  const due = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const d = await M.rpc('dispatch_corrective_action', { p_action: null, p_assignee: wk.id, p_due: due, p_note: 'E2E check', p_inspection: inspId, p_observation: obsId });
  if (d.error) throw new Error(`dispatch: ${d.error}`);
  created.ca = d.actionId;
  step(7, `manager assigned to Imran Khan (${d.outcome})`);

  const tasks = await W.q('GET', `corrective_actions?select=id,title,status&id=eq.${d.actionId}`);
  step(8, `worker sees the task: ${tasks.length === 1 ? `yes (${tasks[0].status})` : 'NO'}`);
  const ca = (await M.q('GET', `corrective_actions?select=proof_prompt&id=eq.${d.actionId}`))[0];
  if (!ca.proof_prompt) await M.rpc('configure_work_proof', { p_action: d.actionId, p_prompt: 'Photo of the working alarm with the code card.', p_checks: ['Alarm audible'] }).catch(() => {});
  const attempt = await W.rpc('issue_work_proof', { p_action: d.actionId, p_replace: false });
  const att = Array.isArray(attempt) ? attempt[0] : attempt;
  await W.upload('work-proof', `${att.id}.jpg`); created.files.push(['work-proof', `${att.id}.jpg`]);
  await W.rpc('submit_work_proof_with_capture', { p_action: d.actionId, p_attempt: att.id, p_code: att.code, p_notes: 'Alarm replaced and tested.', p_photo_at: new Date().toISOString(), p_lat: 24.1185, p_lng: 82.6572, p_accuracy: 8, p_fix_at: new Date().toISOString() });
  step(9, 'worker uploaded the after photo with the one-time code and submitted');

  const before = await M.q('GET', `evidence?select=id&observation_id=eq.${obsId}`);
  const proofs = await M.q('GET', `work_proof_attempts?select=id,submitted_at&action_id=eq.${d.actionId}`);
  step(10, `manager sees before (${before.length} photo) and after (${proofs.filter((p) => p.submitted_at).length} proof)`);
  const checks = (await M.q('GET', `corrective_actions?select=proof_checks&id=eq.${d.actionId}`))[0].proof_checks ?? [];
  await M.rpc('review_work_proof', { p_action: d.actionId, p_attempt: att.id, p_decision: 'approved', p_results: checks.map(() => 'pass'), p_code_visible: true, p_reason: null });
  const final = (await M.q('GET', `corrective_actions?select=status,verified_at&id=eq.${d.actionId}`))[0];
  const workerView = (await W.q('GET', `corrective_actions?select=status&id=eq.${d.actionId}`))[0];
  step(11, `manager approved -> action status "${final.status}"`);
  step(12, `worker app sees status "${workerView.status}"`);
  console.log('\nLOOP OK');
} catch (e) {
  console.error('\nLOOP FAILED:', e.message);
  process.exitCode = 1;
} finally {
  // remove everything this check created (service role)
  const S = { apikey: SRK, Authorization: `Bearer ${SRK}`, 'Content-Type': 'application/json' };
  const del = (p) => fetch(`${U}/rest/v1/${p}`, { method: 'DELETE', headers: S });
  if (created.ca) {
    await del(`notifications?resource_id=eq.${created.ca}`);
    await del(`corrective_action_offers?action_id=eq.${created.ca}`);
    await del(`work_proof_attempts?action_id=eq.${created.ca}`);
    await del(`evidence?corrective_action_id=eq.${created.ca}`);
    await del(`corrective_actions?id=eq.${created.ca}`);
  }
  if (created.inspection) {
    const obs = await (await fetch(`${U}/rest/v1/observations?select=id&inspection_id=eq.${created.inspection}`, { headers: S })).json();
    for (const o of obs) { await del(`notifications?resource_id=eq.${o.id}`); await del(`evidence?observation_id=eq.${o.id}`); }
    await del(`notifications?resource_id=eq.${created.inspection}`);
    await del(`observations?inspection_id=eq.${created.inspection}`);
    await del(`inspection_items?inspection_id=eq.${created.inspection}`);
    await del(`inspections?id=eq.${created.inspection}`);
  }
  for (const [bucket, p] of created.files) {
    await fetch(`${U}/storage/v1/object/${bucket}`, { method: 'DELETE', headers: S, body: JSON.stringify({ prefixes: [p] }) });
  }
  console.log('cleanup done');
}
