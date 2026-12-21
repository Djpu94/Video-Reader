import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { type FakeYouTubeOptions, mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

/*
 * Panel de transcripción (prompt 7). El panel se abre como página con `?tabId=` (Playwright no
 * maneja el panel lateral de Chrome); es el mismo documento y habla por el mismo bus.
 */

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

async function setup(
  context: BrowserContext,
  extensionId: string,
  opts: Partial<FakeYouTubeOptions> = {},
) {
  const setupPage = await context.newPage();
  await setupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  // Sin traducción: el panel muestra y lee las frases en inglés tal cual.
  await setupPage.evaluate(async () => {
    await chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } });
    await chrome.storage.sync.set({
      settings: { schemaVersion: 3, translate: { enabled: false, target: 'es' } },
    });
  });
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
    ...opts,
  });

  const page = await context.newPage();
  const voice: string[] = [];
  page.on('console', (m) => {
    if (m.text().startsWith('[Lee YouTube voz]'))
      voice.push(m.text().replace('[Lee YouTube voz] ', ''));
  });
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');

  const tabId = await setupPage.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    return tab?.id;
  });
  await setupPage.close();
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 720 });
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  return { page, panel, voice };
}

const list = (panel: Page) => panel.getByRole('list', { name: 'Frases del vídeo' });
const videoTime = (page: Page) =>
  page.evaluate(() => document.querySelector('video')?.currentTime ?? 0);

test('clic en una frase: el vídeo salta a ese momento y la lectura sigue desde ahí', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const { page, panel, voice } = await setup(context, extensionId);

  await expect(list(panel).getByRole('listitem')).toHaveCount(4);
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());

  // La frase que suena se marca (aria-current) y se resalta la palabra.
  const current = panel.locator('[aria-current="true"]');
  await expect(current).toContainText('Hello there', { timeout: 10_000 });
  await expect(current.locator('.tp-word')).toBeVisible();

  await list(panel)
    .getByRole('button', { name: /strangers to love/ })
    .click();

  await expect.poll(() => videoTime(page)).toBeGreaterThanOrEqual(6.2);
  expect(await videoTime(page)).toBeLessThan(7.5);
  await expect
    .poll(() => voice.some((l) => l.startsWith('start c3')), { timeout: 5_000 })
    .toBe(true);
  await expect(panel.locator('[aria-current="true"]')).toContainText('strangers to love');
  expect(await page.evaluate(() => document.querySelector('video')?.paused)).toBe(false);
});

test('teclado: flechas entre frases e Intro para saltar; axe sin infracciones', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const { page, panel } = await setup(context, extensionId);
  await expect(list(panel).getByRole('listitem')).toHaveCount(4);

  // Una sola parada de tabulación en la lista: la primera frase.
  await panel.getByRole('searchbox', { name: 'Buscar en la transcripción' }).focus();
  // Los botones anterior/siguiente están desactivados sin búsqueda: el Tab llega a la lista.
  await panel.keyboard.press('Tab');
  await expect(list(panel).getByRole('button', { name: /Music/ })).toBeFocused();
  await panel.keyboard.press('ArrowDown');
  await panel.keyboard.press('ArrowDown');
  await expect(list(panel).getByRole('button', { name: /fine, thanks/ })).toBeFocused();
  await panel.keyboard.press('Enter');
  await expect.poll(() => videoTime(page)).toBeCloseTo(4.3, 1);

  // Búsqueda con conteo.
  await panel.getByRole('searchbox', { name: 'Buscar en la transcripción' }).fill('ARE');
  await expect(panel.getByText('1 de 1')).toBeVisible();

  const result = await new AxeBuilder({ page: panel })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
  ).toEqual([]);
});

test('2.000 frases: se desplaza sin bloqueos de más de 50 ms y solo pinta lo visible', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(90_000);
  const { panel } = await setup(context, extensionId, { generatedCues: 2_000 });
  await expect(list(panel).getByRole('listitem').first()).toHaveAttribute('aria-setsize', '2000');

  await panel.evaluate(() => {
    const long: number[] = [];
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) long.push(entry.duration);
    }).observe({ type: 'longtask' });
    (window as { __longTasks?: number[] }).__longTasks = long;
  });
  const scroller = panel.locator('.tp-scroller');
  const box = await scroller.boundingBox();
  if (!box) throw new Error('sin lista');
  await panel.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 60; i++) {
    await panel.mouse.wheel(0, 1_500);
    await panel.waitForTimeout(16);
  }
  // Salto al final con el teclado (de la fila 0 a la 1999).
  await list(panel).getByRole('listitem').first().getByRole('button').focus();
  await panel.keyboard.press('End');
  await expect(list(panel).getByRole('button', { name: /Frase número 2000 / })).toBeFocused();
  await panel.waitForTimeout(200);

  const longTasks = await panel.evaluate(
    () => (window as { __longTasks?: number[] }).__longTasks ?? [],
  );
  test.info().annotations.push({ type: 'tareas largas', description: JSON.stringify(longTasks) });
  expect(longTasks).toEqual([]);
  expect(await list(panel).getByRole('listitem').count()).toBeLessThan(80);
});
