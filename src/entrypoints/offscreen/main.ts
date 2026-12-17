import { createRouter } from '@/lib/messaging/bus';

/*
 * Documento offscreen (audio, TTS neural, etc.). El SW lo creará con chrome.offscreen.createDocument
 * cuando haga falta; en este prompt solo existe el archivo y su router.
 */
createRouter('offscreen', {
  'offscreen/ping': () => ({ pong: true, from: 'offscreen' }),
}).listen();
