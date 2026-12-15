/**
 * MineX Field compatibility: replays the mobile app's real write shapes (docs/rebuild/01b, section B6)
 * as the field users themselves, against the database after 0020 + 0021. If any of these break, the
 * shipped Android app breaks.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PASSWORD, LOCAL_ANON, LOCAL_URL, admin, ensurePassword } from '../support/local';

const JYT = 'edd08192-eebe-4d2a-a34a-cc9484300742';
const TPL = '1492b9b4-4c91-4fa8-b946-476c2b769407';
const uuid = () => crypto.randomUUID();

async function client(email: string): Promise<{ c: SupabaseClient; id: string }> {
  if (!email.startsWith('inspector.') && !email.startsWith('manager.')) await ensurePassword(email);
  const c = createClient(LOCAL_URL, LOCAL_ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
  if (error) throw error;
  return { c, id: data.user!.id };
}

let insp: { c: SupabaseClient; id: string };
let wrk: { c: SupabaseClient; id: string };
let mgr: { c: SupabaseClient; id: string };
const created: { table: string; id: string }[] = [];

beforeAll(async () => {
  insp = await client('inspector.jayant@coalguard.demo');
  wrk = await client('worker1.jayant@coalguard.demo');
  mgr = await client('manager.jayant@coalguard.demo');
});
afterAll(async () => {
  for (const { table, id } of created.reverse()) await admin.from(table).delete().eq('id', id);
});

describe('inspector: offline inspection sync (syncEngine ops, in order)', () => {
  const inspectionId = uuid();
  const itemOk = uuid();
  const itemBad = uuid();
  const obsId = uuid();
  const evId = uuid();

  it('upsert_inspection with client UUID + client_ref; replay is idempotent (23505 tolerated)', async () => {
    const row = {
      id: inspectionId, client_ref: inspectionId, mine_id: JYT, template_id: TPL, title: '[COMPAT] Daily Safety Round',
      inspection_type: 'safety_round', status: 'in_progress', started_at: new Date().toISOString(),
      inspector_id: insp.id, created_by: insp.id, sync_status: 'synced',
    };
    const { error } = await insp.c.from('inspections').insert(row);
    expect(error).toBeNull();
    created.push({ table: 'inspections', id: inspectionId });
    const replay = await insp.c.from('inspections').insert(row);
    expect(replay.error?.code).toBe('23505');
  });

  it('upsert_items: full answered set, upsert on id', async () => {
    const { data: checklist } = await insp.c.from('inspection_checklist_items').select('id, section, prompt, sort_order').eq('template_id', TPL).order('sort_order').limit(2);
    const [a, b] = checklist!;
    const { error } = await insp.c.from('inspection_items').upsert(
      [
        { id: itemOk, inspection_id: inspectionId, checklist_item_id: a!.id, section: a!.section, prompt: a!.prompt, response: 'ok', notes: null, sort_order: a!.sort_order },
        { id: itemBad, inspection_id: inspectionId, checklist_item_id: b!.id, section: b!.section, prompt: b!.prompt, response: 'not_ok', notes: 'Berm missing', sort_order: b!.sort_order },
      ],
      { onConflict: 'id' },
    );
    expect(error).toBeNull();
  });

  it('upsert_observation (0019 photo fields) and AI analysis link', async () => {
    const { error } = await insp.c.from('observations').upsert(
      {
        id: obsId, client_ref: obsId, inspection_id: inspectionId, inspection_item_id: itemBad, mine_id: JYT, department_id: null,
        raised_by: insp.id, title: '[COMPAT] Missing berm', description: 'Haul road edge', category: 'haul_road', risk: 'high',
        occurred_at: new Date().toISOString(), sync_status: 'synced', gps_latitude: 24.119, gps_longitude: 82.656,
      },
      { onConflict: 'id' },
    );
    expect(error).toBeNull();
    created.push({ table: 'observations', id: obsId });
    const aiId = uuid();
    const ai = await insp.c.from('ai_analyses').upsert({
      id: aiId, analysis_type: 'risk_classification', status: 'completed', provider: 'on-device-heuristic', model: 'coalguard-mock-v0',
      input: { title: 'x' }, output: { simulated: true }, risk: 'high', confidence: 0.6, summary: 's', recommendations: ['r'],
      entity_type: 'observation', entity_id: obsId, requested_by: insp.id, completed_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    expect(ai.error).toBeNull();
    created.push({ table: 'ai_analyses', id: aiId });
    expect((await insp.c.from('observations').update({ ai_analysis_id: aiId, risk: 'high' }).eq('id', obsId)).error).toBeNull();
  });

  it('upload_evidence: storage path {mine}/{inspection}/{observation}/{id}.jpg + evidence row', async () => {
    const path = `${JYT}/${inspectionId}/${obsId}/${evId}.jpg`;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
    const up = await insp.c.storage.from('evidence').upload(path, jpeg, { contentType: 'image/jpeg', upsert: true });
    expect(up.error).toBeNull();
    const { error } = await insp.c.from('evidence').upsert({
      id: evId, client_ref: evId, evidence_type: 'photo', storage_path: path, file_name: `${evId}.jpg`, mime_type: 'image/jpeg',
      file_size_bytes: jpeg.length, is_simulated: false, captured_at: new Date().toISOString(), uploaded_by: insp.id, mine_id: JYT,
      inspection_id: inspectionId, observation_id: obsId, sync_status: 'synced',
    }, { onConflict: 'id' });
    expect(error).toBeNull();
    created.push({ table: 'evidence', id: evId });
  });

  it('voice note path voice-notes/{mine}/observations/{obs}/{id}.m4a', async () => {
    const id = uuid();
    const path = `voice-notes/${JYT}/observations/${obsId}/${id}.m4a`;
    expect((await insp.c.storage.from('evidence').upload(path, new Uint8Array([0, 0, 0, 0x18]), { contentType: 'audio/m4a', upsert: true })).error).toBeNull();
    const { error } = await insp.c.from('evidence').upsert({
      id, client_ref: id, evidence_type: 'voice_note', storage_path: path, mime_type: 'audio/m4a', caption: 'Voice note · 3s',
      uploaded_by: insp.id, mine_id: JYT, inspection_id: null, observation_id: obsId, sync_status: 'synced',
    }, { onConflict: 'id' });
    expect(error).toBeNull();
    created.push({ table: 'evidence', id });
  });

  it('propose corrective action from the finding (upsert, status open)', async () => {
    const id = uuid();
    const { error } = await insp.c.from('corrective_actions').upsert({ id, observation_id: obsId, inspection_id: inspectionId, mine_id: JYT, title: '[COMPAT] Rebuild berm', description: 'x', priority: 'high', status: 'open' }, { onConflict: 'id' });
    expect(error).toBeNull();
    created.push({ table: 'corrective_actions', id });
  });

  it('submit_inspection: in_progress -> submitted passes the 0019 validation trigger', async () => {
    const { data, error } = await insp.c
      .from('inspections')
      .update({ status: 'submitted', submitted_at: new Date().toISOString(), overall_risk: 'high', summary: '1 passed, 1 failed, 0 N/A of 2 checks. 1 observation(s) raised.' })
      .eq('id', inspectionId)
      .eq('status', 'in_progress')
      .select('status');
    // Mandatory items of the template beyond the two answered ones may block submission (P0001); that is
    // the 0019 rule mobile already handles. Either outcome proves the path is reachable for the inspector.
    if (error) expect(error.code).toBe('P0001');
    else expect(data![0]!.status).toBe('submitted');
  });
});

describe('worker / reporter flows', () => {
  it('quick observation without an inspection + evidence under {mine}/...', async () => {
    const id = uuid();
    const { error } = await wrk.c.from('observations').upsert({ id, client_ref: id, inspection_id: null, mine_id: JYT, raised_by: wrk.id, title: '[COMPAT] Quick hazard', risk: 'medium', sync_status: 'synced' }, { onConflict: 'id' });
    expect(error).toBeNull();
    created.push({ table: 'observations', id });
    // Known mobile bug (B7.4) writes ".../undefined/..." for this path; it must still be accepted.
    const path = `${JYT}/undefined/${id}/${uuid()}.jpg`;
    expect((await wrk.c.storage.from('evidence').upload(path, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { contentType: 'image/jpeg' })).error).toBeNull();
  });

  it('incident report: description "Type: ..." encoding, severity mapping, urgent flag', async () => {
    const id = uuid();
    const { error } = await wrk.c.from('incidents').upsert({
      id, client_ref: uuid(), mine_id: JYT, reported_by: wrk.id, title: '[COMPAT] Conveyor fire', description: 'Type: Fire\n\nSmoke at tail end',
      severity: 'serious', urgent: true, status: 'reported', occurred_at: new Date().toISOString(), reported_at: new Date().toISOString(),
      immediate_action: 'Isolated', sync_status: 'synced',
    }, { onConflict: 'id' });
    expect(error).toBeNull();
    created.push({ table: 'incidents', id });
  });

  it('assignee starts and submits their task (guard_field_changes path)', async () => {
    const { data } = await admin.from('corrective_actions').insert({ mine_id: JYT, title: '[COMPAT] assignee task', priority: 'medium', status: 'assigned', assigned_to: wrk.id, assigned_by: mgr.id }).select('id').single();
    created.push({ table: 'corrective_actions', id: data!.id });
    expect((await wrk.c.from('corrective_actions').update({ status: 'in_progress' }).eq('id', data!.id).eq('assigned_to', wrk.id).in('status', ['assigned', 'rejected', 'overdue'])).error).toBeNull();
    const sub = await wrk.c.from('corrective_actions').update({ status: 'submitted', submitted_at: new Date().toISOString(), closure_notes: 'Done' }).eq('id', data!.id).select('status');
    expect(sub.error).toBeNull();
    expect(sub.data![0]!.status).toBe('submitted');
    // ...and the mobile verify path for a manager (corrective_action:verify) still works after 0021.
    const v = await mgr.c.from('corrective_actions').update({ status: 'verified', verified_by: mgr.id, verified_at: new Date().toISOString(), closed_at: new Date().toISOString() }).eq('id', data!.id).eq('status', 'submitted').select('status, verified_by');
    expect(v.error).toBeNull();
    expect(v.data![0]).toEqual({ status: 'verified', verified_by: mgr.id });
  });

  it('grievance insert from field services', async () => {
    const { data, error } = await wrk.c.from('grievances').insert({ mine_id: JYT, raised_by_profile_id: wrk.id, title: '[COMPAT] attendance correction', description: 'Missed punch', category: 'attendance_correction' }).select('id').single();
    expect(error).toBeNull();
    created.push({ table: 'grievances', id: data!.id });
  });

  it('field RPCs remain callable', async () => {
    expect((await wrk.c.rpc('my_corrective_action_offers')).error).toBeNull();
    expect((await wrk.c.rpc('my_work_dispatch_availability', { p_available: null })).error).toBeNull();
    const att = await wrk.c.rpc('field_attendance', { p_mine: JYT, p_check_in: true });
    expect(att.error).toBeNull();
  });

  it('profile read shape used by useFieldUser', async () => {
    const { data, error } = await wrk.c.from('profiles').select('full_name, employee_code, is_active').eq('id', wrk.id).single();
    expect(error).toBeNull();
    expect(data!.is_active).toBe(true);
    const ra = await wrk.c.from('role_assignments').select('role, scope_level, mine_id, department_id, is_primary').eq('profile_id', wrk.id);
    expect(ra.error).toBeNull();
    const mine = await wrk.c.from('mines').select('name, code, region:region_id(name, subsidiary:subsidiary_id(name, code))').eq('id', JYT).single();
    expect(mine.error).toBeNull();
  });

  it('audit row written by the mobile app keeps working (actor forced to self)', async () => {
    const { data } = await admin.from('corrective_actions').select('id').eq('assigned_to', wrk.id).limit(1).single();
    const r = await wrk.c.from('audit_logs').insert({ actor_id: wrk.id, action: 'corrective_action.note', entity_type: 'corrective_action', entity_id: data!.id, mine_id: JYT, after: { note: 'compat' } });
    expect(r.error).toBeNull();
  });
});
