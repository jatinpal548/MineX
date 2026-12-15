import { expect, test } from '@playwright/test';
import { E2E, JYT, admin, eventually, login, makeAction, userId } from './helpers';

test.describe('corrective action governance (asserted in the database)', () => {
  test('manager verifies submitted work: status, verifier, audit row, notification', async ({ page }) => {
    const worker = await userId('worker1.jayant@coalguard.demo');
    const mgr = await userId('manager.jayant@coalguard.demo');
    const id = await makeAction({ title: `${E2E} verify me`, status: 'submitted', assigned_to: worker, submitted_at: new Date().toISOString(), closure_notes: 'Done.' });

    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${id}`);
    await page.getByRole('button', { name: 'Verify and close' }).click();
    await page.getByLabel('Verification note (optional)').fill('Checked on site.');
    await page.getByRole('button', { name: 'Confirm verification' }).click();
    await expect(page.getByText('Verified and closed.')).toBeVisible();

    const ca = (await admin.from('corrective_actions').select('status, verified_by, verified_at').eq('id', id).single()).data!;
    expect(ca).toMatchObject({ status: 'verified', verified_by: mgr });
    expect(ca.verified_at).toBeTruthy();
    const audit = (await admin.from('audit_logs').select('actor_id, after').eq('entity_id', id).eq('action', 'corrective_action.verified')).data!;
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actor_id: mgr, after: { note: 'Checked on site.' } });
    const note = await eventually(
      async () => (await admin.from('notifications').select('title').eq('recipient_id', worker).eq('resource_id', id)).data ?? [],
      (n) => n.length > 0,
    );
    expect(note[0]!.title).toBe('Corrective action verified');

    // Closed actions offer no further workflow, no dispatch, and a single verification entry.
    await page.reload();
    await expect(page.getByRole('region', { name: 'Next step' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Work dispatch' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Audit trail' }).getByText(/verified and closed/)).toHaveCount(1);
  });

  test('reject returns work with a reason', async ({ page }) => {
    const worker = await userId('worker1.jayant@coalguard.demo');
    const id = await makeAction({ title: `${E2E} reject me`, status: 'submitted', assigned_to: worker, submitted_at: new Date().toISOString() });
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${id}`);
    await page.getByRole('button', { name: 'Return for rework' }).click();
    await page.getByLabel('What must be fixed').fill('Guard bolts missing.');
    await page.getByRole('button', { name: 'Return for rework' }).last().click();
    await expect(page.getByText('Returned to the owner for rework.')).toBeVisible();
    const ca = (await admin.from('corrective_actions').select('status, rejection_reason').eq('id', id).single()).data!;
    expect(ca).toEqual({ status: 'rejected', rejection_reason: 'Guard bolts missing.' });
  });

  test('status change is applied and audited', async ({ page }) => {
    const worker = await userId('worker1.jayant@coalguard.demo');
    const id = await makeAction({ title: `${E2E} progress me`, status: 'assigned', assigned_to: worker, assigned_at: new Date().toISOString() });
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${id}`);
    await page.getByRole('button', { name: 'Mark in progress' }).click();
    await expect(page.getByText('Status updated.')).toBeVisible();
    expect((await admin.from('corrective_actions').select('status').eq('id', id).single()).data!.status).toBe('in_progress');
    const audit = (await admin.from('audit_logs').select('after').eq('entity_id', id).eq('action', 'corrective_action.progress')).data!;
    expect(audit[0]!.after).toMatchObject({ from: 'assigned', to: 'in_progress' });
  });

  test('assign an owner through dispatch', async ({ page }) => {
    const id = await makeAction({ title: `${E2E} assign me`, status: 'open' });
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${id}`);
    await page.getByRole('button', { name: 'Assign owner' }).click();
    const owner = page.getByLabel('Owner', { exact: true });
    await expect(owner.locator('option')).not.toHaveCount(1);
    const value = await owner.locator('option').nth(1).getAttribute('value');
    await owner.selectOption(value!);
    await page.getByRole('button', { name: 'Assign', exact: true }).click();
    await expect(page.getByText(/Owner assigned|Offered to/)).toBeVisible();
    const ca = await eventually(
      async () => (await admin.from('corrective_actions').select('status, assigned_to').eq('id', id).single()).data!,
      (c) => c.status !== 'open' || !!c.assigned_to,
    );
    const offers = (await admin.from('corrective_action_offers').select('recipient_id').eq('action_id', id)).data ?? [];
    expect(ca.assigned_to === value || offers.length > 0).toBe(true);
  });

  test('closure evidence upload lands in storage and the evidence table', async ({ page }) => {
    const mgr = await userId('manager.jayant@coalguard.demo');
    const id = await makeAction({ title: `${E2E} evidence`, status: 'in_progress', assigned_to: mgr });
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${id}`);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
    await page.getByLabel('Choose evidence file').setInputFiles({ name: 'fixed.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByText('Evidence attached.')).toBeVisible();
    const ev = (await admin.from('evidence').select('storage_path, uploaded_by, mime_type').eq('corrective_action_id', id)).data!;
    expect(ev).toHaveLength(1);
    expect(ev[0]!.storage_path).toMatch(new RegExp(`^${JYT}/corrective-actions/${id}/[0-9a-f-]+\\.png$`));
    const file = await admin.storage.from('evidence').download(ev[0]!.storage_path);
    expect(file.error).toBeNull();
  });

  test('realtime: a change made elsewhere appears without reload', async ({ page }) => {
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto('/corrective-actions?status=submitted');
    await expect(page.getByText('Live updates on')).toBeVisible({ timeout: 15_000 });
    const title = `${E2E} realtime ${Math.random().toString(36).slice(2, 7)}`;
    await makeAction({ title, status: 'submitted', submitted_at: new Date().toISOString() });
    await expect(page.getByRole('link', { name: title })).toBeVisible({ timeout: 10_000 });
  });
});
