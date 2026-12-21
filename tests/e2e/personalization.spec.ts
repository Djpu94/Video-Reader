import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

/*
 * Personalización de la lectura (prompt 8): perfiles por canal, «Recordar para este canal»,
 * «Leer solo con CC» y el editor de reglas. Voz y traducción simuladas.
 */

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;
const CHANNEL = { channelId: 'UCfixture', author: 'Canal de prueba' };
const PROFILE_VOICE = 'voz-del-perfil';

async function seed(context: BrowserContext, extensionId: string, local: Record<string, unknown>) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.evaluate(async (settings) => {
    await chrome.storage.local.set({
      'lee-youtube:debug': { fakeSpeech: true, fakeTranslation: true },
      settings,
    });
  }, local);
  await page.close();
}

/** Trazas de la página con la hora a la que llegan. */
function logs(page: Page) {
  const lines: { text: string; at: number }[] = [];
  page.on('console', (m) => lines.push({ text: m.text(), at: Date.now() }));
  return {
    at: (prefix: string) => lines.find((l) => l.text.startsWith(prefix))?.at,
    starts: () =>
      lines
        .map((l) => l.text)
        .filter((t) => t.startsWith('[Lee YouTube voz] start '))
        .map((t) => t.replace('[Lee YouTube voz] ', '')),
  };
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

const play = (page: Page) =>
  page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());

test('al entrar en un canal con perfil, su voz e idioma se aplican en menos de 500 ms', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  await seed(context, extensionId, {
    channelProfiles: {
      [CHANNEL.channelId]: {
        name: CHANNEL.author,
        voiceByLang: { es: PROFILE_VOICE },
        translate: { enabled: true, target: 'es' },
        updatedAt: 1,
      },
    },
  });
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
    channel: CHANNEL,
  });
  const page = await context.newPage();
  const log = logs(page);
  await page.goto(WATCH);

  await expect
    .poll(() => log.at('[Lee YouTube] perfil del canal "Canal de prueba" aplicado'), {
      timeout: 10_000,
    })
    .toBeDefined();
  const ready = log.at('Lee YouTube: listo') ?? Number.NaN;
  const applied = log.at('[Lee YouTube] perfil del canal') ?? Number.NaN;
  expect(applied - ready).toBeLessThan(500);

  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');
  await play(page);
  await expect.poll(() => log.starts().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  // Voz del perfil y traducción del perfil (los ajustes generales no traducen).
  const first = log.starts()[0] ?? '';
  expect(first).toContain(`voz=${PROFILE_VOICE}`);
  expect(first).toMatch(/: \[es\] Hello there, how are you\?$/);

  // [Music] (la primera frase) no se lee: lo quita la regla incluida.
  expect(log.starts().some((l) => l.includes('[Music]'))).toBe(false);

  // El popup muestra el perfil activo.
  const popup = await popupFor(context, extensionId);
  await expect(popup.getByTestId('profile-bar')).toContainText('Perfil de Canal de prueba');
});

test('cambiar la velocidad en un canal ofrece recordarla; el perfil aparece en opciones', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  await seed(context, extensionId, {});
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    channel: CHANNEL,
  });
  const page = await context.newPage();
  await page.goto(WATCH);
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');

  const popup = await popupFor(context, extensionId);
  await expect(popup.getByTestId('profile-offer')).toHaveCount(0);
  await popup.getByRole('slider', { name: 'Velocidad' }).focus();
  await popup.keyboard.press('ArrowRight');
  await popup.getByRole('button', { name: 'Recordar para este canal' }).click();
  await expect(popup.getByTestId('profile-bar')).toContainText('Perfil de Canal de prueba');

  const stored = await popup.evaluate(() => chrome.storage.local.get('settings'));
  expect(stored.settings).toMatchObject({
    channelProfiles: { [CHANNEL.channelId]: { name: CHANNEL.author, speed: 1.1 } },
  });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#canales`);
  const card = options.getByTestId(`channel-${CHANNEL.channelId}`);
  await expect(card).toContainText('Velocidad: 1,1×');
  await card.getByRole('button', { name: 'Borrar el perfil de Canal de prueba' }).click();
  await expect(options.getByText(/Aún no hay perfiles/)).toBeVisible();
});

test('«Leer solo con CC»: callado con CC apagado, lee al encenderlo', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  await seed(context, extensionId, { ccOnly: true });
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });
  const page = await context.newPage();
  const log = logs(page);
  await page.goto(WATCH);
  // Prompt 11: sin CC no se buscan subtítulos.
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('off');
  await play(page);
  await page.waitForTimeout(2_500); // c1 empieza a 1,8 s
  expect(log.starts()).toEqual([]);

  await page.locator('.ytp-subtitles-button').click();
  await expect.poll(() => page.evaluate(() => window.__leeyt?.state().status)).toBe('ready');
  await expect.poll(() => log.starts().length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
});

async function expectNoAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
  ).toEqual([]);
}

test('editor de reglas: una expresión mal escrita avisa y la vista previa sigue', async ({
  context,
  extensionId,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html#texto`);
  await options.getByLabel('Prueba con un texto').fill('[Música] Hola eh 😀');
  await expect(options.getByTestId('text-preview')).toContainText('Hola eh');

  await options.getByRole('button', { name: 'Añadir regla' }).click();
  const pattern = options.getByLabel('Buscar (expresión regular)');
  await pattern.fill('(eh');
  await expect(options.getByText(/^La expresión no es válida/)).toBeVisible();
  await pattern.fill('\\s*eh\\b');
  await expect(options.getByTestId('text-preview')).toHaveText(/Se leerá así:\s*Hola$/);
  await expect(options.getByTestId('save-state')).toContainText('Guardado');

  await options.getByLabel('Palabra').fill('Hola');
  await options.getByLabel('Se dice').fill('Ola');
  await options.getByRole('button', { name: 'Añadir', exact: true }).click();
  await expect(options.getByTestId('text-preview')).toHaveText(/Se leerá así:\s*Ola$/);
  await expectNoAxeViolations(options);

  await options.goto(`chrome-extension://${extensionId}/options.html#canales`);
  await expect(options.getByRole('heading', { level: 2, name: 'Canales' })).toBeVisible();
  await expectNoAxeViolations(options);
});
