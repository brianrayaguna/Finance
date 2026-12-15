import { expect, test, type Page } from '@playwright/test';

async function openSettings(page: Page, width: number, hash = '', theme: 'light' | 'dark' = 'light') {
  await page.setViewportSize({ width, height: 860 });
  await page.addInitScript(() => sessionStorage.setItem('neraca.intro', '1'));
  await page.goto('/');
  await page.waitForSelector('.page');
  await page.evaluate(`(async () => {
    const { updateProfile } = await import('/src/store/data.ts');
    const { usePrefs } = await import('/src/store/ui.ts');
    updateProfile({ onboarded: true });
    usePrefs.getState().set({ theme: '${theme}' });
  })()`);
  await visitSettings(page, hash);
}

async function visitSettings(page: Page, suffix: string) {
  await page.evaluate((path) => {
    history.pushState({}, '', '/pengaturan' + path);
    dispatchEvent(new PopStateEvent('popstate'));
  }, suffix);
}

for (const width of [360, 1280]) {
  test(`Pengaturan profil dan kunci periode pada lebar ${width}px`, async ({ page }) => {
    await openSettings(page, width);

    if (width < 600) {
      const nav = page.getByRole('navigation', { name: 'Bagian pengaturan' });
      for (const name of ['Aplikasi', 'Sistem']) {
        await expect(nav.getByRole('heading', { name })).toBeVisible();
      }
      await nav.getByRole('link', { name: /Umum/ }).click();
    } else {
      const tabs = page.getByRole('tablist', { name: 'Bagian pengaturan' });
      await expect(tabs.getByRole('tab')).toHaveCount(6);
      for (const id of ['tampilan', 'preferensi', 'navigasi', 'data', 'tentang', 'profil']) {
        await tabs.getByRole('tab', { selected: true }).press('ArrowRight');
        await expect(page.locator(`#set-${id}`)).toBeVisible();
      }
    }
    const profile = page.locator('#set-profil');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const save = button('Simpan perubahan');
    const name = profile.getByPlaceholder('Nama lengkap');
    await expect(save).toBeDisabled();
    const original = await name.inputValue();
    await name.fill('Uji profil');
    await expect(save).toBeEnabled();
    await button('Batal').click();
    await expect(name).toHaveValue(original);
    await name.fill('Uji profil');
    await save.click();
    await expect(save).toBeDisabled();
    await expect(name).toHaveValue('Uji profil');

    const dialog = page.getByRole('alertdialog');
    for (const action of ['Batal', 'Kunci periode']) {
      await expect(profile.getByText('Periode terbuka')).toBeVisible();
      await button('Kunci periode').click();
      await button('Akhir bulan lalu').click();
      await dialog.getByRole('button', { name: action }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(profile.getByText(/^Dikunci hingga/)).toBeVisible();
    expect(await profile.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await button('Ubah kunci').click();
    await button('Buka kunci').click();
    await dialog.getByRole('button', { name: 'Buka kunci' }).click();
    await expect(profile.getByText('Periode terbuka')).toBeVisible();
  });
}

test('Preferensi dan navigasi mempertahankan pilihan setelah berpindah tab', async ({ page }) => {
  await openSettings(page, 1280, '#preferensi');
  const tab = (name: string) => page.getByRole('tab', { name, exact: true });
  const privacy = page.getByRole('switch', { name: 'Sembunyikan nominal' });
  await tab('Akuntan').click();
  await privacy.click();
  await tab('Navigasi').click();
  const landing = page.getByRole('button', { name: 'Halaman pembuka' });
  await landing.click();
  await page.getByRole('option', { name: 'Transaksi', exact: true }).click();
  await tab('Preferensi').click();
  await expect(tab('Akuntan')).toHaveAttribute('aria-selected', 'true');
  await expect(privacy).toBeChecked();
  await tab('Navigasi').click();
  await expect(landing).toHaveText('Transaksi');
});

test('Draf profil tetap ada saat pindah tab dan dapat dibatalkan', async ({ page }) => {
  await openSettings(page, 1280);
  const name = page.getByPlaceholder('Nama lengkap');
  const original = await name.inputValue();
  await name.fill('Draf');
  await page.getByRole('tab', { name: 'Data', exact: true }).click();
  await page.getByRole('tab', { name: 'Umum', exact: true }).click();
  await expect(name).toHaveValue('Draf');
  await page.getByRole('button', { name: 'Batal', exact: true }).click();
  await expect(name).toHaveValue(original);
});

for (const [width, theme, scale] of [[360, 'light', 1], [412, 'dark', 1.3], [1024, 'light', 1.3], [1280, 'light', 1], [1440, 'dark', 1]] as const) {
  test(`Tata letak pengaturan ${width}px ${theme} ${scale}`, async ({ page }) => {
    await openSettings(page, width, '', theme);
    await page.evaluate((zoom) => { document.documentElement.style.fontSize = `${zoom * 100}%`; }, scale);
    for (const id of ['profil', 'tampilan', 'preferensi', 'navigasi', 'data', 'tentang']) {
      await visitSettings(page, '/' + id);
      const panel = page.locator('#set-' + id);
      await expect(panel).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const overflow = await panel.locator('.settings-controls, .set-row, .period-lock, .theme-tiles, .navset-row, .btn').evaluateAll(
        (items) => items.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className + ' ' + el.textContent?.slice(0, 32)),
      );
      expect.soft(overflow, id).toEqual([]);
    }
  });
}
