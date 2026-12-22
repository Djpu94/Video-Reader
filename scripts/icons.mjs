// Genera public/icon/{16,32,48,128}.png desde scripts/icon.svg con el Chromium de Playwright.
// Uso: node scripts/icons.mjs  (solo al cambiar el diseño; los PNG se guardan en el repo).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const svg = readFileSync(path.join(root, 'scripts/icon.svg'), 'utf8');
const browser = await chromium.launch();
try {
  for (const size of [16, 32, 48, 128]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    // En tamaños pequeños el trazo engorda (2,2 en vez de 1,5) para que el glifo se lea.
    const sized = svg
      .replace('<svg ', `<svg width="${size}" height="${size}" `)
      .replace('stroke-width="1.5"', `stroke-width="${size <= 32 ? 2.2 : 1.5}"`);
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${sized}</body></html>`,
    );
    await page.screenshot({
      path: path.join(root, `public/icon/${size}.png`),
      omitBackground: true,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
console.info('Iconos generados en public/icon/');
