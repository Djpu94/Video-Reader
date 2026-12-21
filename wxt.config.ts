import { createRequire } from 'node:module';
import path from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig } from 'wxt';
import { manifestCommands } from './src/lib/commands';

const require = createRequire(import.meta.url);
/** Worker WASM de Bergamot: se copia tal cual a /bergamot/ (carga sus archivos por ruta relativa). */
const BERGAMOT_DIR = path.join(
  path.dirname(require.resolve('@browsermt/bergamot-translator/package.json')),
  'worker',
);
/** Fonemizador de Piper (eSpeak NG en WASM): código, así que va dentro de la extensión. */
const PIPER_DIR = path.join(
  path.dirname(require.resolve('@diffusionstudio/piper-wasm/package.json')),
  'build',
);
const PIPER_FILES = ['piper_phonemize.js', 'piper_phonemize.wasm'];
const BERGAMOT_FILES = [
  'translator-worker.js',
  'bergamot-translator-worker.js',
  'bergamot-translator-worker.wasm',
];

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Importaciones explícitas: el código se lee igual fuera de WXT (tests, editores).
  imports: false,
  hooks: {
    'build:publicAssets': (_wxt, assets) => {
      for (const file of BERGAMOT_FILES) {
        assets.push({
          absoluteSrc: path.join(BERGAMOT_DIR, file),
          relativeDest: `bergamot/${file}`,
        });
      }
      for (const file of PIPER_FILES) {
        assets.push({ absoluteSrc: path.join(PIPER_DIR, file), relativeDest: `piper/${file}` });
      }
    },
  },
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: {
    name: 'Lee YouTube',
    description: 'Lee en voz alta los subtítulos de YouTube.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'offscreen', 'sidePanel', 'scripting'],
    // Bergamot: registro y modelos de traducción (se descargan una vez; luego, sin conexión).
    host_permissions: ['*://*.youtube.com/*', 'https://bergamot.s3.amazonaws.com/*'],
    // WebAssembly para el traductor Bergamot.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
    commands: manifestCommands(),
  },
});
