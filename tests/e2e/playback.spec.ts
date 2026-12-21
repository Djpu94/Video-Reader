import type { BrowserContext, Page } from '@playwright/test';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
const HELLO = 'Hello there, how are you?';

/**
 * Voz simulada (sin audio): cada locución deja trazas "[Lee YouTube voz] start|end|cancel …".
 * Sin traducción: estas pruebas leen las frases en inglés tal cual.
 */
async function useFakeSpeech(context: BrowserContext, extensionId: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.evaluate(async () => {
    await chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } });
    await chrome.storage.sync.set({
      settings: { schemaVersion: 3, translate: { enabled: false, target: 'es' } },
    });
  });
  return page;
}

function voiceLog(page: Page) {
  const lines: string[] = [];
  page.on('console', (m) => {
    const text = m.text();
    if (text.startsWith('[Lee YouTube voz]')) lines.push(text.replace('[Lee YouTube voz] ', ''));
  });
  return {
    lines,
    starts: () => lines.filter((l) => l.startsWith('start ')),
    count: (prefix: string) => lines.filter((l) => l.startsWith(prefix)).length,
  };
}

const video = {
  time: (p: Page) => p.evaluate(() => document.querySelector('video')?.currentTime ?? 0),
  volume: (p: Page) =>
    p.evaluate(() => {
      const v = document.querySelector('video');
      return { volume: v?.volume, muted: v?.muted };
    }),
};

test('la voz sigue al vídeo y calla en anuncios y pausas; apagar restaura el volumen', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const popup = await useFakeSpeech(context, extensionId);
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });
  const page = await context.newPage();
  const log = voiceLog(page);
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)); // tipo en subtitles.spec.ts.toBe('ready');

  await page.evaluate(() => {
    const v = document.querySelector('video') as HTMLVideoElement;
    v.volume = 0.8;
    return v.play();
  });

  // 1. Lee la frase de 1,8 s cuando llega y baja el volumen del vídeo mientras habla.
  await expect.poll(() => log.starts().join('\n'), { timeout: 10_000 }).toContain(HELLO);
  await expect.poll(() => video.volume(page).then((v) => v.volume)).toBeCloseTo(0.24);

  // 2. Anuncio: corta al momento y no habla mientras dura, aunque el vídeo avance.
  const startsBeforeAd = log.starts().length;
  await page.evaluate(() => document.querySelector('#movie_player')?.classList.add('ad-showing'));
  await expect.poll(() => log.count('cancel c1')).toBe(1);
  await expect.poll(() => video.time(page), { timeout: 10_000 }).toBeGreaterThan(6.6);
  expect(log.starts().length).toBe(startsBeforeAd); // pasaron 2 frases sin voz
  await page.evaluate(() =>
    document.querySelector('#movie_player')?.classList.remove('ad-showing'),
  );

  // 3. Seek atrás: vuelve a leer; pausa del usuario: calla y no vuelve a hablar.
  await page.evaluate(() => {
    (document.querySelector('video') as HTMLVideoElement).currentTime = 1.5;
  });
  await expect.poll(() => log.starts().filter((l) => l.includes(HELLO)).length).toBe(2);
  await page.evaluate(() => document.querySelector('video')?.pause());
  await expect.poll(() => log.count('cancel c1')).toBe(2);
  const startsAtPause = log.starts().length;
  await page.waitForTimeout(2_500);
  expect(log.starts().length).toBe(startsAtPause);
  expect((await video.volume(page)).volume).toBe(0.8);

  // 4. Apagar el interruptor a mitad de frase: el volumen vuelve EXACTAMENTE al original.
  await page.evaluate(() => {
    const v = document.querySelector('video') as HTMLVideoElement;
    v.currentTime = 1.5;
    return v.play();
  });
  await expect.poll(() => log.starts().filter((l) => l.includes(HELLO)).length).toBe(3);
  await expect.poll(() => video.volume(page).then((v) => v.volume)).toBeCloseTo(0.24);
  const tabId = await popup.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    return tab?.id;
  });
  await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`);
  await popup.getByRole('switch', { name: 'Leer en voz alta' }).click();
  await expect.poll(() => video.volume(page)).toEqual({ volume: 0.8, muted: false });
  expect(log.count('cancel c1')).toBe(3);
  const startsAtOff = log.starts().length;
  await page.waitForTimeout(3_000); // el vídeo sigue y pasa por 4,3 s y 6,2 s
  expect(log.starts().length).toBe(startsAtOff);
});
