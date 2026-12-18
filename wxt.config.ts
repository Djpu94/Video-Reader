import preact from '@preact/preset-vite';
import { defineConfig } from 'wxt';
import { manifestCommands } from './src/lib/commands';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  // Importaciones explícitas: el código se lee igual fuera de WXT (tests, editores).
  imports: false,
  vite: () => ({
    plugins: [preact()],
  }),
  manifest: {
    name: 'Lee YouTube',
    description: 'Lee en voz alta los subtítulos de YouTube.',
    minimum_chrome_version: '116',
    permissions: ['storage', 'offscreen', 'sidePanel', 'scripting'],
    host_permissions: ['*://*.youtube.com/*'],
    commands: manifestCommands(),
  },
});
