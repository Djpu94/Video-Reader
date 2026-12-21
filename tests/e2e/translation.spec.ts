import type { BrowserContext, Page } from '@playwright/test';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

/** Voz y traducción simuladas (sin audio, sin modelos): "[es] texto". */
async function setup(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.evaluate(async () => {
    await chrome.storage.local.set({
      'lee-youtube:debug': { fakeSpeech: true, fakeTranslation: true },
    });
  });
  await page.close();
}

function logs(page: Page) {
  const voice: string[] = [];
  const translation: string[] = [];
  page.on('console', (m) => {
    const text = m.text();
    if (text.startsWith('[Lee YouTube voz] ')) voice.push(text.replace('[Lee YouTube voz] ', ''));
    if (text.startsWith('[Lee YouTube traducción] ')) translation.push(text);
  });
  return { voice, translation, starts: () => voice.filter((l) => l.startsWith('start ')) };
}

async function popupFor(context: BrowserContext, extensionId: string) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const tabId = await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    return tab?.id;
  });
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`);
  return popup;
}

test('un vídeo en inglés se lee en español; la segunda vez, desde la caché', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(90_000);
  await setup(context, extensionId);
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });
  const page = await context.newPage();
  let log = logs(page);
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');

  // Interruptor "Traducir a español" en el popup.
  const popup = await popupFor(context, extensionId);
  const toggle = popup.getByRole('switch', { name: 'Traducir a español' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(popup.getByTestId('translate-status')).toContainText(
    'Listo para traducir sin conexión · simulado',
  );

  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());
  await expect.poll(() => log.starts().join('\n'), { timeout: 15_000 }).toContain('c1 ×');
  const c1 = log.starts().find((l) => l.startsWith('start c1 '));
  expect(c1).toMatch(/: \[es\] Hello there, how are you\?$/);
  await expect.poll(() => log.starts().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(log.starts().every((l) => / \[es\] /.test(l))).toBe(true);
  expect(log.translation.some((l) => l.includes('traducidas'))).toBe(true);

  // Volver a ver el mismo vídeo: todo sale de la caché.
  log = logs(page);
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');
  await expect
    .poll(() => log.translation.join('\n'), { timeout: 10_000 })
    .toContain('desde la caché');
  expect(log.translation.some((l) => l.includes('traducidas'))).toBe(false);
});

test('las frases salen con los tiempos originales', async ({ context, extensionId }) => {
  test.setTimeout(60_000);
  await setup(context, extensionId);
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });
  const opts = await context.newPage();
  await opts.goto(`chrome-extension://${extensionId}/options.html#traduccion`);
  await opts.getByRole('switch', { name: 'Traducir a español' }).click();
  await expect(opts.getByTestId('save-state')).toContainText('Guardado');

  const page = await context.newPage();
  const starts: { text: string; at: number }[] = [];
  page.on('console', async (m) => {
    if (!m.text().startsWith('[Lee YouTube voz] start ')) return;
    const at = await page.evaluate(() => document.querySelector('video')?.currentTime ?? 0);
    starts.push({ text: m.text(), at });
  });
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());
  await expect
    .poll(() => starts.some((s) => s.text.includes('start c2 ')), { timeout: 15_000 })
    .toBe(true);
  // c1 empieza a 1,8 s y c2 a 4,3 s (con 150 ms de anticipación).
  const c1 = starts.find((s) => s.text.includes('start c1 '));
  const c2 = starts.find((s) => s.text.includes('start c2 '));
  expect(c1?.text).toContain('[es] ');
  expect(c1?.at).toBeGreaterThan(1.5);
  expect(c1?.at).toBeLessThan(2.1);
  expect(c2?.at).toBeGreaterThan(4.0);
  expect(c2?.at).toBeLessThan(4.6);
});
