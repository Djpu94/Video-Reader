// Prepara la subida a Chrome Web Store: comprueba el manifest de la build, empaqueta con
// `wxt zip` y escribe la suma SHA-256 junto al .zip.
// Uso: pnpm release  (después de lint, tests y E2E en verde).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, '.output');
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });

run('npx wxt zip');

const manifest = JSON.parse(readFileSync(path.join(output, 'chrome-mv3/manifest.json'), 'utf8'));
const problems = [];
const ALLOWED_PERMISSIONS = ['storage', 'offscreen', 'sidePanel'];
for (const permission of manifest.permissions ?? []) {
  if (!ALLOWED_PERMISSIONS.includes(permission))
    problems.push(`permiso no revisado: ${permission}`);
}
if (manifest.manifest_version !== 3) problems.push('no es Manifest V3');
if (!manifest.icons?.['128']) problems.push('falta el icono de 128 px');
if (!manifest.default_locale) problems.push('falta default_locale');
for (const locale of ['es', 'en']) {
  const file = path.join(output, `chrome-mv3/_locales/${locale}/messages.json`);
  const messages = JSON.parse(readFileSync(file, 'utf8'));
  const description = messages.manifest_description?.message ?? '';
  if (description.length > 132) problems.push(`${locale}: descripción de más de 132 caracteres`);
}
if (problems.length) {
  console.error(`\nLa build no está lista:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}

const zips = readdirSync(output).filter((name) => name.endsWith('-chrome.zip'));
for (const name of zips) {
  const file = path.join(output, name);
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  writeFileSync(`${file}.sha256`, `${hash}  ${name}\n`);
  const sizeMb = (statSync(file).size / 1_000_000).toFixed(1);
  console.info(`\n${name} · ${sizeMb} MB · sha256 ${hash}`);
}
