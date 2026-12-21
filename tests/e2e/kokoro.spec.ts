import { createReadStream } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import catalog from '../../src/lib/speech/neural/catalog.json' with { type: 'json' };
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

/**
 * Doblaje con Kokoro-82M real (onnxruntime-web con varios hilos) de punta a punta. Opcional:
 * necesita el modelo de 92 MB en disco, así que no corre en CI.
 *   KOKORO_E2E_DIR=<carpeta con model_quantized.onnx y ef_dora.bin> pnpm test:e2e kokoro
 * Los archivos se copian al OPFS de la extensión desde un servidor local: pasar 92 MB por
 * `route.fulfill` tumba el navegador de Playwright. La descarga en sí ya la prueban los tests
 * unitarios y el E2E de Piper. Después se corta la red.
 */
const MODEL_DIR = process.env.KOKORO_E2E_DIR;
const DORA = 'kokoro:ef_dora';
const LATENCY_BUDGET_MS = 1_500;
const WARM_UP_MS = 8_000;

test.skip(!MODEL_DIR, 'define KOKORO_E2E_DIR para probar el doblaje con Kokoro real');

/** Sirve `files` (nombre → ruta) por HTTP con CORS en un puerto libre. */
async function serveFiles(files: Record<string, string>): Promise<{ url: string; close(): void }> {
  const server = http.createServer((req, res) => {
    const file = files[decodeURIComponent((req.url ?? '/').slice(1))];
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'access-control-allow-origin': '*',
      'content-type': 'application/octet-stream',
    });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

test('doblaje: con la voz Kokoro, el original se silencia y se lee en español sin red', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(240_000);
  const dir = MODEL_DIR ?? '';
  const dora = catalog.voices.find((v) => v.id === DORA);
  if (!dora?.style) throw new Error(`falta ${DORA} en el catálogo`);
  const nameOf = (url: string) => url.slice(url.lastIndexOf('/') + 1);
  const server = await serveFiles({
    [nameOf(catalog.kokoro.model.url)]: path.join(dir, 'model_quantized.onnx'),
    [nameOf(dora.style.url)]: path.join(dir, 'ef_dora.bin'),
    [nameOf(catalog.phonemizerData.url)]: path.resolve(
      import.meta.dirname,
      '../../node_modules/@diffusionstudio/piper-wasm/build/piper_phonemize.data',
    ),
  });

  // 1. Archivos en el OPFS de la extensión, como los deja una descarga verificada.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#voz`);
  expect(await options.evaluate(() => self.crossOriginIsolated)).toBe(true);
  await options.evaluate(
    async ({ base, names }) => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('voices', {
        create: true,
      });
      for (const name of names) {
        const bytes = await (await fetch(base + name)).arrayBuffer();
        const writable = await (
          await folder.getFileHandle(name, { create: true })
        ).createWritable();
        await writable.write(bytes);
        await writable.close();
      }
      // Traducción simulada ("[es] texto"): lo que se prueba aquí es la voz.
      await chrome.storage.local.set({ 'lee-youtube:debug': { fakeTranslation: true } });
    },
    {
      base: server.url,
      names: [catalog.kokoro.model.url, dora.style.url, catalog.phonemizerData.url].map(nameOf),
    },
  );
  server.close();

  // 2. "Doblar el vídeo" en opciones: la voz ya está, así que se elige para español.
  await options.reload();
  await options.getByRole('switch', { name: 'Doblar el vídeo' }).click();
  await expect(options.getByTestId('dubbing-status')).toContainText(
    'Se dobla con Dora · Kokoro, sin conexión.',
  );

  // 2. Sin red: solo queda lo descargado (YouTube sigue simulado por rutas).
  await context.unrouteAll();
  await context.route(/^https:\/\/(huggingface\.co|cdn\.jsdelivr\.net)\//, (route) =>
    route.abort('internetdisconnected'),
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

  // 3. Con el vídeo en pausa se adelantan las primeras frases (carga el modelo). Luego, play.
  await page.waitForTimeout(WARM_UP_MS);
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());

  await expect.poll(() => latencies.length, { timeout: 30_000 }).toBeGreaterThan(1);
  test.info().annotations.push({ type: 'latencia', description: `${latencies.join(', ')} ms` });
  expect(fallbacks).toEqual([]);
  expect(latencies[0]).toBeLessThan(LATENCY_BUDGET_MS);
  // Modo doblaje: el audio original, silenciado.
  expect(await page.evaluate(() => document.querySelector('video')?.muted)).toBe(true);
});
