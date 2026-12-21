import type { BrowserContext, Page } from '@playwright/test';
import type { SubtitlesState } from '@/lib/contracts';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
const EN_AUTO = { languageCode: 'en', kind: 'asr', name: 'English (auto-generated)' } as const;
const EN = { languageCode: 'en', name: 'English' } as const;

declare global {
  interface Window {
    __leeyt?: {
      state(): SubtitlesState;
      dump(): { text: string }[];
      cues(): { text: string; lang: string }[];
    };
  }
}

const state = (page: Page) => page.evaluate(() => window.__leeyt?.state() ?? null);
const settled = async (page: Page) => {
  await expect.poll(() => state(page).then((s) => s?.status)).not.toMatch(/loading|undefined/);
  return state(page);
};

test('proveedor 1 (captura): reutiliza el json3 del reproductor y el popup lo resume', async ({
  context,
  extensionId,
}) => {
  const hits = await mockYouTube(context, { tracks: [EN_AUTO] });
  const page = await context.newPage();
  await page.goto(WATCH);

  expect(await settled(page)).toMatchObject({
    status: 'ready',
    source: 'capture',
    cueCount: 4, // frases tras segmentar los subtítulos automáticos
    mode: 'complete',
    track: { id: 'a.en', kind: 'auto', lang: 'en' },
  });
  expect(hits.timedtext).toBe(1); // solo la petición del reproductor, ninguna propia
  // Deja los subtítulos como estaban: apagados y sin el estilo que los ocultaba.
  await expect(page.locator('.ytp-subtitles-button')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#lee-youtube-hide-captions')).toHaveCount(0);

  const dumped = await page.evaluate(() => window.__leeyt?.dump().map((c) => c.text));
  expect(dumped?.[0]).toBe("so today we're going to talk about captions.");

  // El popup, apuntando a esa pestaña, lo resume.
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  const tabId = await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    return tab?.id;
  });
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`);
  await expect(popup.getByTestId('notice')).toHaveText('Subtítulos listos · 4 frases · inglés');
  await expect(popup.getByRole('combobox', { name: 'Subtítulos del vídeo' })).toHaveValue('a.en');
  await expect(popup.getByTestId('track-kind')).toHaveText('Automáticos');
});

/** Ajustes guardados antes de abrir YouTube (sync, como los guarda la extensión). */
async function seedSettings(
  context: BrowserContext,
  extensionId: string,
  settings: Record<string, unknown>,
) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.evaluate(async (s) => {
    await chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } });
    await chrome.storage.sync.set({ settings: { schemaVersion: 3, ...s } });
  }, settings);
  return page;
}

test('apagada no busca subtítulos (ni CC ni peticiones); al activarla, sí', async ({
  context,
  extensionId,
}) => {
  const setup = await seedSettings(context, extensionId, { enabled: false });
  const hits = await mockYouTube(context, { tracks: [EN] });
  const page = await context.newPage();
  await page.goto(WATCH);
  await expect.poll(() => state(page).then((s) => s?.status)).toBe('off');
  await page.waitForTimeout(1_000);
  expect(hits).toEqual({ timedtext: 0, transcript: 0 });
  await expect(page.locator('.ytp-subtitles-button')).toHaveAttribute('aria-pressed', 'false');

  await setup.evaluate(() =>
    chrome.storage.sync.set({ settings: { schemaVersion: 3, enabled: true } }),
  );
  expect(await settled(page)).toMatchObject({ status: 'ready', source: 'capture' });
  expect(hits.timedtext).toBe(1);
});

test('sin traducción local al idioma de la persona: la traducción automática de YouTube', async ({
  context,
  extensionId,
}) => {
  await seedSettings(context, extensionId, { translate: { enabled: true, target: 'haw' } });
  await mockYouTube(context, { tracks: [EN] });
  const page = await context.newPage();
  await page.goto(WATCH);
  await expect
    .poll(() => state(page).then((s) => s?.track), { timeout: 20_000 })
    .toMatchObject({ lang: 'haw', translatedFrom: 'en' });
  const cues = await page.evaluate(() => window.__leeyt?.cues() ?? []);
  expect(cues[0]?.text).toMatch(/^\[haw\] /);
  expect(cues[0]?.lang).toBe('haw');
});

test('proveedor 2 (transcripción) cuando timedtext viene vacío', async ({ context }) => {
  const hits = await mockYouTube(context, { tracks: [EN], timedtext: false });
  const page = await context.newPage();
  await page.goto(WATCH);
  expect(await settled(page)).toMatchObject({
    status: 'ready',
    source: 'transcript',
    cueCount: 3,
    track: { id: '.en', kind: 'manual' },
  });
  expect(hits.transcript).toBe(1);
});

test('proveedor 3 (DOM, en vivo) cuando fallan captura y transcripción', async ({ context }) => {
  await mockYouTube(context, { tracks: [EN], timedtext: false, transcript: false });
  const page = await context.newPage();
  await page.goto(WATCH);
  expect(await settled(page)).toMatchObject({ status: 'ready', source: 'dom', mode: 'live' });
  // Los subtítulos quedan encendidos y visibles: el proveedor los lee mientras se reproduce.
  await expect(page.locator('.ytp-subtitles-button')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => state(page).then((s) => s?.cueCount ?? 0)).toBeGreaterThanOrEqual(2);
  const cues = await page.evaluate(() => window.__leeyt?.cues() ?? []);
  expect(cues[0]).toMatchObject({ text: 'Hello there', lang: 'en' });
});

test('vídeo sin subtítulos → no-subtitles', async ({ context }) => {
  await mockYouTube(context, { tracks: [] });
  const page = await context.newPage();
  await page.goto(WATCH);
  expect(await settled(page)).toEqual({ status: 'no-subtitles', videoId: VIDEO_ID });
});
