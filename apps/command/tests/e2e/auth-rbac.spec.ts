import { expect, test } from '@playwright/test';
import { DEMO_PASSWORD } from '../support/local';
import { JYT, admin, login, signOut } from './helpers';

test.describe('authentication', () => {
  test('wrong password is rejected with a clear message', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Work email').fill('manager.jayant@coalguard.demo');
    await page.getByLabel('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('Email or password is incorrect');
  });

  test('protected routes redirect to sign-in and return afterwards', async ({ page }) => {
    await page.goto('/corrective-actions?status=submitted');
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByLabel('Work email').fill('manager.jayant@coalguard.demo');
    await page.getByLabel('Password').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/corrective-actions\?status=submitted/);
    await expect(page.getByRole('heading', { level: 1, name: 'Corrective actions' })).toBeVisible();
  });

  test('session survives a reload; sign-out clears the session and the cache', async ({ page }) => {
    await login(page, 'manager.jayant@coalguard.demo');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    const userId = await page.evaluate(() => JSON.parse(localStorage.getItem('minex.command.auth') ?? '{}').user?.id as string);
    await signOut(page);
    expect(await page.evaluate(() => localStorage.getItem('minex.command.auth'))).toBeNull();
    const cached = await page.evaluate(
      (id) =>
        new Promise<boolean>((resolve) => {
          const req = indexedDB.open('keyval-store');
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('keyval')) return resolve(false);
            const get = db.transaction('keyval').objectStore('keyval').get(`minex.command.cache.${id}`);
            get.onsuccess = () => resolve(get.result !== undefined);
            get.onerror = () => resolve(false);
          };
          req.onerror = () => resolve(false);
        }),
      userId,
    );
    expect(cached).toBe(false);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe('role-based access', () => {
  test('field inspector is sent to MineX Field', async ({ page }) => {
    await login(page, 'inspector.jayant@coalguard.demo', { expectShell: false });
    await expect(page.getByRole('heading', { name: 'This account uses MineX Field on Android.' })).toBeVisible();
  });

  test('worker is sent to MineX Field', async ({ page }) => {
    await login(page, 'worker1.jayant@coalguard.demo', { expectShell: false });
    await expect(page.getByRole('heading', { name: 'This account uses MineX Field on Android.' })).toBeVisible();
  });

  test('HR officer sees people screens but not inspections', async ({ page }) => {
    await login(page, 'hr.jayant@coalguard.demo');
    const nav = page.getByRole('navigation', { name: 'Sections' });
    await expect(nav.getByRole('link', { name: 'Grievances' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Inspections' })).toHaveCount(0);
    await page.goto('/compliance');
    await expect(page.getByText('This page does not exist or is outside your role.')).toBeVisible();
  });

  test('manager cannot open another mine\'s records (RLS, not just the UI)', async ({ page }) => {
    const other = (await admin.from('mines').select('id').neq('id', JYT).limit(1).single()).data!.id;
    const { data } = await admin
      .from('corrective_actions')
      .insert({ mine_id: other, title: '[E2E] other-mine action', priority: 'low', status: 'open' })
      .select('id')
      .single();
    await login(page, 'manager.jayant@coalguard.demo');
    await page.goto(`/corrective-actions/${data!.id}`);
    await expect(page.getByRole('alert')).toContainText('not found or outside your scope');
    await admin.from('corrective_actions').delete().eq('id', data!.id);
  });

  test('deactivated account is locked out of the app', async ({ page }) => {
    const id = (await admin.from('profiles').select('id').eq('email', 'safety.jayant@coalguard.demo').single()).data!.id;
    await admin.from('profiles').update({ is_active: false }).eq('id', id);
    try {
      await login(page, 'safety.jayant@coalguard.demo', { expectShell: false });
      await expect(page.getByRole('heading', { name: 'This account has been deactivated.' })).toBeVisible();
    } finally {
      await admin.from('profiles').update({ is_active: true }).eq('id', id);
    }
  });
});
