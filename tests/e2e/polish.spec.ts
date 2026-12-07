import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, _electron as electron } from '@playwright/test';
import { openTestAccount } from './accountFixture';

test('3.9: drawers, karaoke sencillo y Pulso conservan la reproducción al cambiar de vista', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'proyecta-polish-'));
  const env = { ...process.env, TUBEDECK_USER_DATA_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  const app = await electron.launch({ args: [path.resolve('out/main/index.js')], env });
  try {
    const page = await app.firstWindow();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openTestAccount(app, page);
    const taste = page.getByRole('dialog', { name: 'Ajustar mi radio' });
    await expect(taste).toBeVisible();
    await taste.getByRole('button', { name: 'Omitir por ahora' }).click();
    await page.setViewportSize({ width: 1366, height: 768 });
    const media = await page.locator('audio, canvas').elementHandles();
    expect(media.length).toBeGreaterThan(0);
    await page.getByRole('radio', { name: 'Sencilla', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Karaoke en vista sencilla', exact: true })).toBeVisible();
    await page.getByRole('radio', { name: 'DJ', exact: true }).click();
    for (const handle of media) expect(await handle.evaluate((node) => node.isConnected)).toBe(true);

    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Ajustes del Sistema' });
    await expect(drawer).toBeVisible();
    const close = drawer.getByRole('button', { name: 'Cerrar Ajustes' });
    expect((await close.boundingBox())!.y).toBeGreaterThanOrEqual(48);
    await drawer.getByRole('button', { name: 'Modo Pulso', exact: true }).click();
    await expect(drawer.getByRole('checkbox', { name: 'Saltar el silencio inicial' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Video y pantallas', exact: true }).click();
    await expect(drawer.getByRole('switch', { name: 'Viñeta reactiva en Pantalla 2' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: 'Ajustes', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
    await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
