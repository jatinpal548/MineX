import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD } from '../support/local';
import { E2E, JYT, admin, eventually, login, signOut, totp, userId } from './helpers';

test.describe('Supabase-native MFA', () => {
  test('enroll, sign in with a code, then remove the factor', async ({ page }) => {
    test.setTimeout(120_000);
    const email = 'maintenance.jayant@coalguard.demo';
    const id = await userId(email);
    // Start clean: remove any factor left by an earlier run.
    const { data: factors } = await admin.auth.admin.mfa.listFactors({ userId: id });
    for (const f of factors?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: id, id: f.id });

    await login(page, email);
    await page.goto('/profile');
    const section = page.getByRole('region', { name: 'Two-step verification' });
    await section.getByRole('button', { name: 'Set up authenticator app' }).click();
    const secret = (await section.locator('.select-all').innerText()).replace(/\s/g, '');
    expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
    await section.getByLabel('Verification code').fill(totp(secret));
    await section.getByRole('button', { name: 'Turn on' }).click();
    await expect(section.getByText('On', { exact: true })).toBeVisible();

    // Sign-in now requires the second factor (AAL2) before any data loads.
    await signOut(page);
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
    await page.getByLabel('Authentication code').fill('000000');
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('alert')).toContainText('not valid');
    // Use a code from a fresh 30 s window: the enrollment code must not be replayable.
    await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 500);
    await page.getByLabel('Authentication code').fill(totp(secret));
    await page.getByRole('button', { name: 'Verify' }).click();
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();

    // Unenroll.
    await page.goto('/profile');
    await section.getByRole('button', { name: 'Remove' }).click();
    await section.getByRole('group', { name: 'Confirm removal' }).getByRole('button', { name: 'Remove' }).click();
    await expect(section.getByRole('button', { name: 'Set up authenticator app' })).toBeVisible();
    const after = await admin.auth.admin.mfa.listFactors({ userId: id });
    expect((after.data?.factors ?? []).filter((f) => f.status === 'verified')).toHaveLength(0);
  });
});

test.describe('inspection issue assignment (skill-based)', () => {
  test('confirm trade, pick a qualified worker, assignment recorded', async ({ page }) => {
    const insp = await userId('inspector.jayant@coalguard.demo');
    const worker = await userId('worker2.jayant@coalguard.demo');
    // Isolation: a worker with open work is (correctly) not offered new work, so clear earlier E2E tasks.
    const cleanup = async () => {
      await admin.from('corrective_actions').delete().like('title', '[E2E%').eq('assigned_to', worker);
      await admin.from('inspections').delete().like('title', '[E2E%assignment round');
    };
    await cleanup();
    test.info().annotations.push({ type: 'cleanup', description: 'removes E2E assignment fixtures' });
    // Fixture: submitted inspection with one open finding, a worker qualified for "electrical".
    const { data: i } = await admin
      .from('inspections')
      .insert({ mine_id: JYT, inspector_id: insp, created_by: insp, title: `${E2E} assignment round`, status: 'submitted', submitted_at: new Date().toISOString() })
      .select('id')
      .single();
    const { data: o } = await admin
      .from('observations')
      .insert({ mine_id: JYT, inspection_id: i!.id, raised_by: insp, title: `${E2E} exposed live terminal`, risk: 'high', status: 'action_required' })
      .select('id')
      .single();
    await admin.from('dispatch_roster').upsert({ mine_id: JYT, worker_id: worker, skills: ['electrical'], shift: 'any', skills_valid_until: null });
    await admin.from('work_dispatch_availability').upsert({ profile_id: worker, accepting_work: true });

    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/inspections/${i!.id}`);
    const panel = page.getByRole('region', { name: 'Assign inspection issues' });
    await panel.getByRole('option', { name: /exposed live terminal/ }).click();
    await panel.getByLabel(/Required trade/).selectOption('electrical');
    await panel.getByRole('button', { name: 'Confirm trade' }).click();
    await expect(page.getByText('Required trade confirmed.')).toBeVisible();
    expect((await admin.from('observations').select('required_skill').eq('id', o!.id).single()).data!.required_skill).toBe('electrical');

    const candidate = panel.getByRole('button', { name: /Assign .*exposed live terminal/ }).first();
    await expect(candidate).toBeVisible();
    await candidate.click();
    await panel.getByLabel('Work instructions').fill('Isolate, test dead, fit shroud.');
    await panel.getByRole('button', { name: 'Confirm assignment' }).click();
    await expect(page.getByText(/assigned to|Offered to/)).toBeVisible();

    const ca = await eventually(
      async () => (await admin.from('corrective_actions').select('id, assigned_to, status, work_instructions').eq('observation_id', o!.id)).data ?? [],
      (r) => r.length > 0,
    );
    expect(ca).toHaveLength(1);
    expect(ca[0]!.work_instructions ?? '').toContain('Isolate');
    await cleanup();
  });
});
