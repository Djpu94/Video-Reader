import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, launch, test } from './fixtures';

/*
 * Prompt 9: bienvenida, interfaz en inglés, exportar/cargar subtítulos y copia de los ajustes.
 */

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

async function expectNoAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
  ).toEqual([]);
}

async function extensionIdOf(context: BrowserContext): Promise<string> {
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent('serviceworker');
  return new URL(worker.url()).host;
}

test.describe('bienvenida', () => {
  test.use({ keepOnboarding: true });

  test('se abre al instalar; 3 pasos con teclado, axe sin infracciones y se puede saltar', async ({
    context,
  }) => {
    const welcome =
      context.pages().find((p) => p.url().includes('/onboarding.html')) ??
      (await context.waitForEvent('page', {
        predicate: (p) => p.url().includes('/onboarding.html'),
      }));
    await expect(
      welcome.getByRole('heading', { level: 1, name: '¿Qué hace Vozía?' }),
    ).toBeVisible();
    await expect(welcome.getByText('Paso 1 de 3', { exact: true })).toBeVisible();
    await expectNoAxeViolations(welcome);

    await welcome.getByRole('button', { name: 'Empezar' }).click();
    await expect(welcome.getByRole('heading', { name: 'Elige voz y velocidad' })).toBeFocused();
    await welcome.getByRole('slider', { name: 'Velocidad' }).focus();
    await welcome.keyboard.press('ArrowRight');
    await expectNoAxeViolations(welcome);

    await welcome.getByRole('button', { name: 'Me gusta así' }).click();
    await expect(welcome.getByRole('heading', { name: '¡Todo listo!' })).toBeFocused();
    await expect(welcome.getByRole('button', { name: 'Probar ahora' })).toBeVisible();
    await expectNoAxeViolations(welcome);

    // La velocidad elegida queda guardada.
    const saved = await welcome.evaluate(() => chrome.storage.sync.get('settings'));
    expect(saved.settings).toMatchObject({ speed: 1.1 });

    const closed = welcome.waitForEvent('close');
    await welcome.getByRole('button', { name: 'Lo haré después' }).click();
    await closed;
  });
});

test('con Chrome en inglés la interfaz sale en inglés', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lee-yt-en-'));
  const context = await launch(dir, 'en-US');
  try {
    const id = await extensionIdOf(context);
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    await expect(popup.getByRole('switch', { name: 'Read aloud' })).toBeVisible();
    expect(await popup.evaluate(() => document.documentElement.lang)).toBe('en');

    await popup.goto(`chrome-extension://${id}/options.html#privacidad`);
    await expect(popup.getByRole('heading', { level: 2, name: 'Privacy' })).toBeVisible();
    await expect(popup.getByText(/Zero telemetry/)).toBeVisible();
    await expectNoAxeViolations(popup);

    const manifest = await popup.evaluate(() => ({
      name: chrome.runtime.getManifest().name,
      description: chrome.i18n.getMessage('manifest_description'),
    }));
    expect(manifest.name).toBe('Vozía');
    expect(manifest.description).toMatch(/^Reads YouTube subtitles aloud/);
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

async function openPanel(context: BrowserContext, extensionId: string) {
  const setupPage = await context.newPage();
  await setupPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await setupPage.evaluate(() =>
    chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } }),
  );
  await mockYouTube(context, { tracks: [{ languageCode: 'en', name: 'English' }] });
  const page = await context.newPage();
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');
  const tabId = await setupPage.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
    return tab?.id;
  });
  await setupPage.close();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/sidepanel.html?tabId=${tabId}`);
  await panel.getByRole('button', { name: 'Archivos' }).click();
  return { page, panel };
}

const phrases = (panel: Page) =>
  panel.getByRole('list', { name: 'Frases del vídeo' }).getByRole('listitem').allTextContents();

test('exportar SRT y volver a cargarlo da las mismas frases; quitarlo vuelve a YouTube', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const { page, panel } = await openPanel(context, extensionId);
  const before = await phrases(panel);
  expect(before).toHaveLength(4);

  const download = panel.waitForEvent('download');
  await panel.getByRole('button', { name: 'Exportar transcripción' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.srt$/);
  const dir = mkdtempSync(path.join(tmpdir(), 'lee-yt-srt-'));
  try {
    const saved = path.join(dir, 'mio.srt');
    await file.saveAs(saved);
    const srt = readFileSync(saved, 'utf8');
    expect(srt).toContain('00:00:01,800 --> 00:00:04,200');

    await panel.getByLabel('Cargar subtítulos (SRT o VTT)').setInputFiles(saved);
    await expect(panel.getByText('Usando mio.srt')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__leeyt?.state().source)).toBe('file');
    await expect.poll(() => phrases(panel)).toEqual(before);

    // Un archivo sin frases: error claro y se sigue con el anterior.
    const bad = path.join(dir, 'malo.srt');
    writeFileSync(bad, 'esto no es un subtítulo');
    await panel.getByLabel('Cargar subtítulos (SRT o VTT)').setInputFiles(bad);
    await expect(panel.getByRole('alert')).toContainText('no tiene frases con tiempos');
    expect(await page.evaluate(() => window.__leeyt?.state().source)).toBe('file');

    await panel.getByRole('button', { name: 'Volver a los de YouTube' }).click();
    await expect.poll(() => page.evaluate(() => window.__leeyt?.state().source)).toBe('capture');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await expectNoAxeViolations(panel);
});

test('importar ajustes: una copia inválida avisa y no cambia nada; restablecer pide confirmación', async ({
  context,
  extensionId,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#datos`);
  await options.evaluate(() =>
    chrome.storage.sync.set({ settings: { schemaVersion: 2, speed: 1.6 } }),
  );
  const stored = () =>
    options.evaluate(async () => ({
      ...(await chrome.storage.sync.get('settings')),
      ...(await chrome.storage.local.get('settings')),
    }));
  const before = await stored();

  const dir = mkdtempSync(path.join(tmpdir(), 'lee-yt-json-'));
  try {
    const invalid = path.join(dir, 'malo.json');
    writeFileSync(
      invalid,
      JSON.stringify({ kind: 'lee-youtube/settings', settings: { schemaVersion: 2, speed: 99 } }),
    );
    await options.getByLabel('Importar ajustes').setInputFiles(invalid);
    await expect(options.getByRole('alert')).toHaveText(
      'No se importó nada: el valor de «speed» no es válido.',
    );
    expect(await stored()).toEqual(before);

    // Exportar y volver a importar.
    const download = options.waitForEvent('download');
    await options.getByRole('button', { name: 'Exportar ajustes' }).click();
    const backup = path.join(dir, 'copia.json');
    await (await download).saveAs(backup);
    expect(JSON.parse(readFileSync(backup, 'utf8').replace(/^﻿/, ''))).toMatchObject({
      kind: 'lee-youtube/settings',
      settings: { speed: 1.6 },
    });

    await options.getByRole('button', { name: 'Restablecer ajustes' }).click();
    await expect(
      options.getByRole('dialog', { name: '¿Restablecer todos los ajustes?' }),
    ).toBeVisible();
    await expectNoAxeViolations(options);
    await options.getByRole('button', { name: 'Sí, restablecer' }).click();
    await expect(options.getByText('Ajustes restablecidos')).toBeVisible();
    expect(await stored()).toEqual({});

    await options.getByLabel('Importar ajustes').setInputFiles(backup);
    await expect(options.getByText('Ajustes importados')).toBeVisible();
    await expect
      .poll(
        async () => (await options.evaluate(() => chrome.storage.sync.get('settings'))).settings,
      )
      .toMatchObject({ speed: 1.6 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  await options.goto(`chrome-extension://${extensionId}/options.html#privacidad`);
  await expect(options.getByText(/Cero telemetría/)).toBeVisible();
  await expectNoAxeViolations(options);
});
