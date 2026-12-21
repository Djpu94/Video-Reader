import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext } from '@playwright/test';
import catalog from '../../src/lib/speech/neural/catalog.json' with { type: 'json' };
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

/**
 * Voz natural real (Piper + onnxruntime-web) de punta a punta. Opcional: necesita el modelo
 * de 63 MB en disco, así que no corre en CI.
 *   PIPER_E2E_DIR=<carpeta con es_ES-davefx-medium.onnx y .onnx.json> pnpm test:e2e neural
 * La "red" de Hugging Face y jsDelivr se sirve desde disco; después se corta toda la red.
 */
const MODEL_DIR = process.env.PIPER_E2E_DIR;
const DAVE = 'piper:es_ES-davefx-medium';
const LATENCY_BUDGET_MS = 1_500;
const WARM_UP_MS = 5_000;

test.skip(!MODEL_DIR, 'define PIPER_E2E_DIR para probar la voz natural real');

async function serveVoiceFiles(context: BrowserContext, dir: string) {
  const entry = catalog.voices.find((v) => v.id === DAVE);
  if (!entry?.model || !entry.config) throw new Error(`falta ${DAVE} en el catálogo`);
  const local: Record<string, string> = {
    [entry.model.url]: path.join(dir, 'es_ES-davefx-medium.onnx'),
    [entry.config.url]: path.join(dir, 'es_ES-davefx-medium.onnx.json'),
    [catalog.phonemizerData.url]: path.resolve(
      import.meta.dirname,
      '../../node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.data',
    ),
  };
  for (const [url, file] of Object.entries(local)) {
    await context.route(url, (route) =>
      route.fulfill({
        body: readFileSync(file),
        headers: { 'access-control-allow-origin': '*' },
      }),
    );
  }
}

test('voz natural: se descarga, queda lista sin conexión y lee el vídeo sin red', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(180_000);
  await serveVoiceFiles(context, MODEL_DIR ?? '');

  // 1. Descarga desde las opciones: progreso y después "Lista sin conexión".
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#voz`);
  await options.getByRole('button', { name: /voz Dave$/ }).click();
  await expect(options.getByText(/Descargando voz/).first()).toBeVisible();
  await expect(options.getByText('Lista sin conexión').first()).toBeVisible({ timeout: 90_000 });

  // 2. Sin red: solo queda lo descargado (YouTube sigue simulado por rutas).
  await context.unrouteAll();
  await context.route(/^https:\/\/(huggingface\.co|cdn\.jsdelivr\.net)\//, (route) =>
    route.abort('internetdisconnected'),
  );
  await options.evaluate(
    (voiceId) =>
      chrome.storage.sync.set({
        // Sin traducción: el vídeo en inglés se lee tal cual con la voz elegida para inglés.
        settings: {
          schemaVersion: 3,
          voiceByLang: { en: voiceId },
          translate: { enabled: false, target: 'es' },
        },
      }),
    DAVE,
  );
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });

  const page = await context.newPage();
  const latencies: number[] = [];
  const fallbacks: string[] = [];
  page.on('console', (m) => {
    const text = m.text();
    const started = /^\[Lee YouTube voz neuronal\] suena en (\d+) ms/.exec(text);
    if (started?.[1]) latencies.push(Number(started[1]));
    if (text.includes('uso la voz del sistema')) fallbacks.push(text);
  });
  await page.goto(`https://www.youtube.com/watch?v=${VIDEO_ID}`);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');

  // 3. Modelo en caché: con el vídeo en pausa el planificador adelanta las primeras frases,
  // lo que crea el offscreen y carga la voz (~1 s + ~2,7 s en frío). Luego, play.
  await page.waitForTimeout(WARM_UP_MS);
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());

  await expect.poll(() => latencies.length, { timeout: 20_000 }).toBeGreaterThan(1);
  test.info().annotations.push({ type: 'latencia', description: `${latencies.join(', ')} ms` });
  expect(fallbacks).toEqual([]);
  expect(latencies[0]).toBeLessThan(LATENCY_BUDGET_MS);
});
