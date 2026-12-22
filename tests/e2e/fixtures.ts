import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type BrowserContext, test as base, chromium } from '@playwright/test';

export const EXTENSION_PATH = path.resolve(import.meta.dirname, '../../.output/chrome-mv3');

interface Options {
  /** La bienvenida se abre sola al instalar; se cierra salvo en sus propios tests. */
  keepOnboarding: boolean;
}

interface Fixtures {
  userDataDir: string;
  context: BrowserContext;
  extensionId: string;
  /** Abre un contexto nuevo sobre el mismo perfil (simula cerrar y reabrir Chrome). */
  relaunch: () => Promise<BrowserContext>;
}

export async function launch(userDataDir: string, lang = 'es-ES'): Promise<BrowserContext> {
  return chromium.launchPersistentContext(userDataDir, {
    // Idioma de la interfaz de Chrome: el de chrome.i18n (los textos de los tests están en español).
    locale: lang,
    // En Linux Chrome ignora --lang y toma el idioma del entorno; en Windows usa --lang.
    env: { ...process.env, LANGUAGE: lang },
    channel: 'chromium', // el headless nuevo admite extensiones
    headless: !process.env.HEADED,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      // El <video> de la página simulada se reproduce sin gesto del usuario.
      '--autoplay-policy=no-user-gesture-required',
      `--lang=${lang}`,
    ],
  });
}

export const test = base.extend<Options & Fixtures>({
  keepOnboarding: [false, { option: true }],
  // biome-ignore lint/correctness/noEmptyPattern: firma de fixtures de Playwright
  userDataDir: async ({}, use) => {
    if (!existsSync(path.join(EXTENSION_PATH, 'manifest.json'))) {
      throw new Error('Falta la build: ejecuta `pnpm build` antes de `pnpm test:e2e`.');
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'lee-yt-e2e-'));
    await use(dir);
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  },
  context: async ({ userDataDir, keepOnboarding }, use) => {
    const context = await launch(userDataDir);
    if (!keepOnboarding) {
      context.on('page', (page) => {
        void page
          .waitForURL(/\/onboarding\.html/, { timeout: 10_000 })
          .then(() => page.close())
          .catch(() => undefined); // otra página: se deja
      });
    }
    await use(context);
    await context.close();
  },
  extensionId: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    await use(id);
  },
  relaunch: async ({ userDataDir }, use) => {
    const opened: BrowserContext[] = [];
    await use(async () => {
      const ctx = await launch(userDataDir);
      opened.push(ctx);
      return ctx;
    });
    await Promise.all(opened.map((c) => c.close()));
  },
});

export const expect = test.expect;
