import { expect, test } from './fixtures';

const FIRST = 'dQw4w9WgXcQ';
const SECOND = 'jNQXAC9IVRw';

test('el content script anuncia el videoId y sigue la navegación SPA', async ({
  context,
  extensionId,
}) => {
  expect(extensionId).toBeTruthy(); // asegura que la extensión está cargada
  // YouTube simulado: sin red y determinista.
  await context.route('https://www.youtube.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>YT</title><body></body>',
    }),
  );

  const page = await context.newPage();
  const logs: string[] = [];
  page.on('console', (msg) => logs.push(msg.text()));

  await page.goto(`https://www.youtube.com/watch?v=${FIRST}`);
  await expect.poll(() => logs).toContain(`Lee YouTube: listo en ${FIRST}`);
  await expect.poll(() => logs).toContain('[Lee YouTube] MAIN world conectado');

  // Navegación interna de YouTube: cambia la URL sin recargar y emite yt-navigate-finish.
  await page.evaluate((id) => {
    history.pushState(null, '', `/watch?v=${id}`);
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, SECOND);
  await expect.poll(() => logs).toContain(`Lee YouTube: listo en ${SECOND}`);
});
