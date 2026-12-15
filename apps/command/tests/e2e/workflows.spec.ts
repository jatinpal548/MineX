import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { E2E, JYT, admin, eventually, login, userId } from './helpers';

test.describe('grievances', () => {
  test('raised from the field, worked through every state, audited and notified', async ({ page }) => {
    const worker = await userId('worker1.jayant@coalguard.demo');
    const hr = await userId('hr.jayant@coalguard.demo');
    const mgr = await userId('manager.jayant@coalguard.demo');
    const { data } = await admin
      .from('grievances')
      .insert({ mine_id: JYT, raised_by_profile_id: worker, title: `${E2E} canteen water`, description: 'No drinking water at the canteen.', assigned_to: hr })
      .select('id')
      .single();
    const id = data!.id as string;

    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/grievances/${id}`);
    await page.getByRole('button', { name: 'Acknowledge' }).click();
    await expect.poll(async () => (await admin.from('grievances').select('status').eq('id', id).single()).data!.status).toBe('acknowledged');
    await page.getByRole('button', { name: 'Start review' }).click();
    await expect.poll(async () => (await admin.from('grievances').select('status').eq('id', id).single()).data!.status).toBe('investigating');
    await page.getByLabel('Resolution note').fill('Water cooler repaired and tested.');
    await page.getByRole('button', { name: 'Mark resolved' }).click();
    await expect.poll(async () => (await admin.from('grievances').select('status').eq('id', id).single()).data!.status).toBe('resolved');
    await page.getByRole('button', { name: 'Close grievance' }).click();
    await expect.poll(async () => (await admin.from('grievances').select('status').eq('id', id).single()).data!.status).toBe('closed');

    const g = (await admin.from('grievances').select('resolution_notes, resolved_at').eq('id', id).single()).data!;
    expect(g.resolution_notes).toBe('Water cooler repaired and tested.');
    expect(g.resolved_at).toBeTruthy();
    const audit = (await admin.from('audit_logs').select('action, actor_id').eq('entity_id', id).order('created_at')).data!;
    expect(audit.map((a) => a.action)).toEqual(['grievance.acknowledged', 'grievance.investigating', 'grievance.resolved', 'grievance.closed']);
    expect(audit.every((a) => a.actor_id === mgr)).toBe(true);
    const notes = await eventually(
      async () => (await admin.from('notifications').select('title').eq('recipient_id', hr).eq('resource_id', id)).data ?? [],
      (n) => n.length >= 4,
    );
    expect(notes.map((n) => n.title)).toEqual(expect.arrayContaining(['Grievance acknowledged', 'Grievance closed']));
  });
});

test.describe('work proof review', () => {
  test('reviewer approves coded photo proof; action verified through review_work_proof', async ({ page }) => {
    const actionId = 'a4000000-0000-4000-8000-000000000017';
    const attempt = (await admin.from('work_proof_attempts').select('id').eq('action_id', actionId).not('submitted_at', 'is', null).order('issued_at', { ascending: false }).limit(1).single()).data;
    test.skip(!attempt, 'work-proof demo not seeded (node supabase/seed/demo-seed.mjs --work-proof)');
    // Reset the demo attempt to "awaiting review".
    await admin.from('work_proof_attempts').update({ reviewed_at: null, reviewer_id: null, decision: null, results: null, code_visible: null, reason: null }).eq('id', attempt!.id);
    await admin.from('corrective_actions').update({ status: 'submitted', verified_at: null, verified_by: null, closed_at: null }).eq('id', actionId);

    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${actionId}`);
    const proof = page.getByRole('region', { name: 'Work proof' });
    await expect(proof.getByText('Awaiting review')).toBeVisible();
    await proof.getByRole('radiogroup').first().getByText('Yes').click();
    const groups = proof.getByRole('radiogroup');
    for (let i = 1; i < (await groups.count()); i++) await groups.nth(i).getByText('Pass').click();
    await proof.getByRole('button', { name: 'Approve and close' }).click();
    await expect(page.getByText('Proof approved.')).toBeVisible();

    const a = (await admin.from('work_proof_attempts').select('decision, reviewer_id').eq('id', attempt!.id).single()).data!;
    expect(a).toMatchObject({ decision: 'approved', reviewer_id: await userId('manager.jayant@coalguard.demo') });
    expect((await admin.from('corrective_actions').select('status').eq('id', actionId).single()).data!.status).toBe('verified');
  });
});

test.describe('reports, notifications, evidence, mine scope', () => {
  test('CSV export contains exactly the rows in scope', async ({ page }) => {
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto('/reports');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Download Corrective action summary as CSV/i }).click();
    const file = await download;
    const text = readFileSync((await file.path())!, 'utf8').replace(/^\uFEFF/, '');
    const lines = text.trim().split(/\r?\n/);
    const { count } = await admin.from('corrective_actions').select('id', { count: 'exact', head: true }).eq('mine_id', JYT);
    expect(lines.length - 1).toBe(count);
    expect(file.suggestedFilename()).toMatch(/^minex-corrective-actions-\d{4}-\d{2}-\d{2}\.csv$/);
  });

  test('notifications: unread badge, mark read persists', async ({ page }) => {
    const mgr = await userId('manager.jayant@coalguard.demo');
    const title = `${E2E} notice`;
    const { data } = await admin.from('notifications').insert({ recipient_id: mgr, title, body: 'Test', status: 'unread', action_url: '/dashboard' }).select('id').single();
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto('/notifications');
    await page.getByRole('button', { name: `Mark "${title}" as read` }).click();
    await expect.poll(async () => (await admin.from('notifications').select('status, read_at').eq('id', data!.id).single()).data!.status).toBe('read');
  });

  test('evidence thumbnails load through signed URLs and open full size', async ({ page }) => {
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto('/observations/a2000000-0000-4000-8000-000000000001');
    const thumb = page.getByRole('region', { name: /Evidence/ }).locator('img').first();
    await expect(thumb).toBeVisible();
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await thumb.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Simulated (demo)')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('mine switcher scopes every screen and survives navigation', async ({ page }) => {
    // A regional manager covers several mines.
    const email = 'e2e.regional@coalguard.test';
    let { data: user } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (!user) {
      const created = await admin.auth.admin.createUser({ email, password: 'E2e-Regional#2026', email_confirm: true });
      user = { id: created.data.user!.id };
    }
    await admin.auth.admin.updateUserById(user.id, { password: 'E2e-Regional#2026' });
    const region = (await admin.from('mines').select('region_id').eq('id', JYT).single()).data!.region_id;
    await admin.from('profiles').update({ full_name: 'E2E Regional GM', is_active: true }).eq('id', user.id);
    await admin.from('role_assignments').delete().eq('profile_id', user.id);
    await admin.from('role_assignments').insert({ profile_id: user.id, role: 'REGIONAL_GM', scope_level: 'region', region_id: region, is_primary: true });
    const mines = (await admin.from('mines').select('id, name').eq('region_id', region)).data!;
    test.skip(mines.length < 2, 'region has a single mine');

    await page.goto('/login');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill('E2e-Regional#2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    const picker = page.getByRole('combobox', { name: 'Mine' });
    await expect(picker).toBeVisible();
    await picker.selectOption(JYT);
    await expect(page).toHaveURL(new RegExp(`mine=${JYT}`));
    await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Corrective actions' }).click();
    await expect(page).toHaveURL(new RegExp(`/corrective-actions\\?.*mine=${JYT}`));
    const { count } = await admin.from('corrective_actions').select('id', { count: 'exact', head: true }).eq('mine_id', JYT);
    await expect(page.getByText(new RegExp(`${count!.toLocaleString('en-IN')} in scope`))).toBeVisible();
  });

  test('unknown records show a scoped not-found error, not a crash', async ({ page }) => {
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto('/inspections/00000000-0000-4000-8000-000000000000');
    await expect(page.getByRole('alert')).toContainText('not found or outside your scope');
    await page.goto('/no-such-page');
    await expect(page.getByText('This page does not exist or is outside your role.')).toBeVisible();
  });
});
