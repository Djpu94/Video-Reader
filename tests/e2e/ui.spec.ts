import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { mockYouTube, VIDEO_ID } from './fake-youtube';
import { expect, test } from './fixtures';

const WATCH = `https://www.youtube.com/watch?v=${VIDEO_ID}`;

async function openWatch(context: BrowserContext) {
  await mockYouTube(context, {
    tracks: [{ languageCode: 'en', name: 'English' }],
    playableMedia: true,
  });
  const page = await context.newPage();
  await page.goto(WATCH);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as { __leeyt?: { state(): { status: string } } }).__leeyt?.state().status,
      ),
    )
    .toBe('ready');
  return page;
}

async function popupFor(context: BrowserContext, extensionId: string, page?: Page) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  if (page) {
    const tabId = await popup.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/*' });
      return tab?.id;
    });
    await popup.goto(`chrome-extension://${extensionId}/popup.html?tabId=${tabId}`);
  }
  await popup.setViewportSize({ width: 360, height: 820 });
  return popup;
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

for (const scheme of ['light', 'dark'] as const) {
  test(`axe sin infracciones AA (tema ${scheme === 'light' ? 'claro' : 'oscuro'})`, async ({
    context,
    extensionId,
  }) => {
    const page = await openWatch(context);
    const popup = await popupFor(context, extensionId, page);
    await popup.emulateMedia({ colorScheme: scheme });
    await expect(popup.getByTestId('notice')).toContainText('Subtítulos listos');
    await popup.getByRole('button', { name: /Más opciones/ }).click();
    expect(await axe(popup)).toEqual([]);

    // Apagado y con el selector de voz abierto.
    await popup.getByRole('switch', { name: 'Leer en voz alta' }).click();
    await expect(popup.getByTestId('status-pill')).toHaveText('Apagado');
    expect(await axe(popup)).toEqual([]);
    await popup.getByRole('button', { name: 'Cambiar voz' }).click();
    await expect(popup.getByRole('dialog', { name: 'Elige una voz' })).toBeVisible();
    expect(await axe(popup)).toEqual([]);

    // Página de opciones, las dos secciones.
    const options = await context.newPage();
    await options.emulateMedia({ colorScheme: scheme });
    await options.goto(`chrome-extension://${extensionId}/options.html#voz`);
    await expect(options.getByRole('heading', { name: 'Voz y lectura' })).toBeVisible();
    expect(await axe(options)).toEqual([]);
    await options.getByRole('link', { name: 'Sincronización' }).click();
    await expect(options.getByRole('heading', { name: 'Sincronización', level: 2 })).toBeVisible();
    expect(await axe(options)).toEqual([]);
    await options.getByRole('link', { name: 'Traducción' }).click();
    await expect(options.getByRole('heading', { name: 'Traducción', level: 2 })).toBeVisible();
    await expect(options.getByTestId('translate-status')).not.toHaveAttribute(
      'data-kind',
      'checking',
    );
    expect(await axe(options)).toEqual([]);

    // Sin vídeo (pestaña que no es YouTube).
    const empty = await popupFor(context, extensionId);
    await empty.emulateMedia({ colorScheme: scheme });
    await expect(empty.getByTestId('status-pill')).toHaveText('Sin vídeo');
    expect(await axe(empty)).toEqual([]);
  });
}

test('el popup se maneja solo con teclado y el foco siempre se ve', async ({
  context,
  extensionId,
}) => {
  const page = await openWatch(context);
  const popup = await popupFor(context, extensionId, page);
  const toggle = popup.getByRole('switch', { name: 'Leer en voz alta' });
  await expect(toggle).toBeChecked();

  /** Tab hasta llegar a `target`, comprobando que cada parada tiene el contorno de foco. */
  async function tabTo(name: string) {
    for (let i = 0; i < 30; i++) {
      await popup.keyboard.press('Tab');
      const focused = await popup.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const label =
          el.getAttribute('aria-label') ??
          (el.getAttribute('aria-labelledby')
            ? document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent
            : null) ??
          (el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null) ??
          el.textContent;
        return {
          label: label?.trim() ?? '',
          outline: style.outlineStyle,
          width: style.outlineWidth,
        };
      });
      expect(focused, 'el foco no debe perderse').not.toBeNull();
      expect(focused?.outline, `foco visible en "${focused?.label}"`).toBe('solid');
      expect(focused?.width).toBe('3px');
      if (focused?.label === name) return;
    }
    throw new Error(`No se llegó a "${name}" con Tab`);
  }

  await tabTo('Leer en voz alta');
  await popup.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await popup.keyboard.press('Space');
  await expect(toggle).toBeChecked();

  await tabTo('Velocidad');
  await popup.keyboard.press('ArrowRight');
  await expect(popup.getByRole('slider', { name: 'Velocidad' })).toHaveAttribute(
    'aria-valuetext',
    '1,1×',
  );

  await tabTo('Más opciones (tono, volumen, desfase)');
  await popup.keyboard.press('Enter');
  await expect(popup.getByRole('slider', { name: 'Tono' })).toBeVisible();
  await tabTo('Tono');

  // Selector de voz: se abre con teclado, Esc lo cierra y el foco vuelve a "Cambiar voz".
  await popup.getByRole('button', { name: 'Cambiar voz' }).focus();
  await popup.keyboard.press('Enter');
  await expect(popup.getByRole('dialog', { name: 'Elige una voz' })).toBeVisible();
  await popup.keyboard.press('Escape');
  await expect(popup.getByRole('dialog')).toBeHidden();
  await expect(popup.getByRole('button', { name: 'Cambiar voz' })).toBeFocused();

  // Los ajustes se guardaron.
  const saved = await popup.evaluate(() => chrome.storage.sync.get('settings'));
  expect(saved.settings).toMatchObject({ enabled: true, speed: 1.1 });
});

test('cambiar la velocidad en el popup se oye en menos de 1 s (la frase se repite)', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const setup = await context.newPage();
  await setup.goto(`chrome-extension://${extensionId}/popup.html`);
  // Sin traducción: lo que se mide es el cambio de velocidad.
  await setup.evaluate(async () => {
    await chrome.storage.local.set({ 'lee-youtube:debug': { fakeSpeech: true } });
    await chrome.storage.sync.set({
      settings: { schemaVersion: 3, translate: { enabled: false, target: 'es' } },
    });
  });
  await setup.close();

  const page = await openWatch(context);
  const lines: { at: number; text: string }[] = [];
  page.on('console', (m) => {
    if (m.text().startsWith('[Lee YouTube voz]')) {
      lines.push({ at: Date.now(), text: m.text().replace('[Lee YouTube voz] ', '') });
    }
  });
  const popup = await popupFor(context, extensionId, page);
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).play());
  await expect
    .poll(() => lines.some((l) => l.text.startsWith('start c1')), { timeout: 10_000 })
    .toBe(true);

  // A mitad de "Hello there, how are you?": velocidad al máximo con el teclado.
  const slider = popup.getByRole('slider', { name: 'Velocidad' });
  await slider.focus();
  const changedAt = Date.now();
  await popup.keyboard.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', '3×');

  await expect
    .poll(() => lines.find((l) => l.at >= changedAt && /^start c1 ×([3-9])/.test(l.text)), {
      timeout: 2_000,
    })
    .toBeTruthy();
  const restart = lines.find((l) => l.at >= changedAt && /^start c1 ×[3-9]/.test(l.text));
  expect(lines.some((l) => l.at >= changedAt && l.text.startsWith('cancel c1'))).toBe(true);
  expect((restart?.at ?? Number.POSITIVE_INFINITY) - changedAt).toBeLessThan(1_000);
});

test('botón en la barra del reproductor, junto a CC: alterna la lectura', async ({
  context,
  extensionId,
}) => {
  const page = await openWatch(context);
  const button = page.locator('#video-reader-button');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(button).toHaveAccessibleName('Detener lectura en voz alta');
  expect(
    await page.evaluate(
      () => document.getElementById('video-reader-button')?.nextElementSibling?.className,
    ),
  ).toBe('ytp-subtitles-button');

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect(button).toHaveAccessibleName('Leer subtítulos en voz alta');
  await button.focus();
  await expect(button.locator('.vr-tip')).toHaveText('Leer subtítulos en voz alta');

  const popup = await popupFor(context, extensionId, page);
  await expect(popup.getByRole('switch', { name: 'Leer en voz alta' })).not.toBeChecked();
  await popup.getByRole('switch', { name: 'Leer en voz alta' }).click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
});
