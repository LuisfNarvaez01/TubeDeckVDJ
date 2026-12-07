import { expect, type ElectronApplication, type Page } from '@playwright/test';

/** Test-only IPC response; no credentials, saved accounts or production auth changes. */
export async function openTestAccount(app: ElectronApplication, page: Page): Promise<void> {
  await page.locator('.px-splash').waitFor();
  await expect.poll(async () => {
    const status = await page.evaluate(() => window.tubedeckAPI.accountStatus());
    return status.success ? status.data.state : 'checking';
  }, { timeout: 15_000 }).not.toBe('checking');
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('account:status');
    ipcMain.handle('account:status', () => ({ success: true, data: {
      state: 'signed-in', business: { code: 'QA', name: 'Cabina de prueba' },
      user: { name: 'Prueba', username: 'qa', role: 'admin' }, plan: 'proyecta',
      subscription: 'ACTIVE', offlineUntil: null, viaPos: false, error: null, businessChoices: null
    } }));
  });
  await page.reload();
}
