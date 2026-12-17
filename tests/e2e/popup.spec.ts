import { expect, test } from './fixtures';

test('el interruptor "Leer en voz alta" persiste al recargar y entre sesiones', async ({
  context,
  extensionId,
  relaunch,
}) => {
  const popupUrl = `chrome-extension://${extensionId}/popup.html`;
  const page = await context.newPage();
  await page.goto(popupUrl);

  const toggle = page.getByRole('switch', { name: 'Leer en voz alta' });
  await expect(toggle).toBeEnabled();
  await expect(toggle).toBeChecked(); // valor por defecto

  await toggle.click();
  await expect(toggle).not.toBeChecked();

  await page.reload();
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();

  // Cerrar el navegador y volver a abrir el mismo perfil.
  await context.close();
  const again = await relaunch();
  const page2 = await again.newPage();
  await page2.goto(popupUrl);
  const toggle2 = page2.getByRole('switch', { name: 'Leer en voz alta' });
  await expect(toggle2).toBeEnabled();
  await expect(toggle2).not.toBeChecked();
});
