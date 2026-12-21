import { z } from 'zod';
import { CueSchema } from '../contracts/media';
import { SubtitlesStateSchema } from '../contracts/subtitles';
import { SubtitleFilePayloadSchema } from '../contracts/transcript';
import { VideoIdSchema } from './protocol';

/*
 * Puente MAIN world ↔ content script (isolated) sobre window.postMessage.
 *
 * Protocolo:
 *  1. El content script genera un nonce aleatorio por pestaña (por documento: YouTube es SPA, así
 *     que vive mientras la pestaña no recargue).
 *  2. Lo envía en un "handshake". El MAIN world acepta SOLO el primero; si el MAIN world arranca
 *     antes, pide el handshake con "hello" (sin datos).
 *  3. A partir de ahí todo mensaje lleva el nonce y se descarta si no coincide o no valida con Zod.
 *
 * Ambos scripts corren en document_start, antes que cualquier script de la página, así que la
 * página no puede adelantarse al handshake. No es un secreto criptográfico frente a la página
 * (comparten window), pero impide mensajes falsificados posteriores y cruces con otros frames.
 */

export const BRIDGE_NS = 'lee-youtube';

/** Mensajes MAIN → isolated. */
export const ToIsolatedSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('main/ready') }),
  z.object({ type: z.literal('main/player-video'), videoId: VideoIdSchema.nullable() }),
  z.object({ type: z.literal('main/subtitles-state'), state: SubtitlesStateSchema }),
  /** Canal del vídeo (perfiles por canal, prompt 8); null si no se sabe. */
  z.object({
    type: z.literal('main/video-info'),
    videoId: VideoIdSchema,
    channel: z.object({ channelId: z.string().min(1), channelName: z.string() }).nullable(),
  }),
  /** Frases del vídeo: lista completa (`append: false`) o un lote nuevo en modo live. */
  z.object({
    type: z.literal('main/cues'),
    videoId: z.string(),
    mode: z.enum(['complete', 'live']),
    append: z.boolean(),
    cues: z.array(CueSchema),
    /** Pista de origen (opcional, prompt 5). */
    trackId: z.string().optional(),
  }),
]);
export type ToIsolated = z.infer<typeof ToIsolatedSchema>;

/** Mensajes isolated → MAIN. */
export const ToMainSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('isolated/get-player-video') }),
  z.object({ type: z.literal('isolated/select-track'), trackId: z.string().min(1) }),
  z.object({ type: z.literal('isolated/reload-subtitles') }),
  z.object({ type: z.literal('isolated/get-cues') }),
  /** Encender CC en el reproductor y volver a buscar subtítulos. */
  z.object({ type: z.literal('isolated/enable-cc') }),
  /**
   * Prompt 11: solo se buscan subtítulos con la lectura activada. `lang` es el idioma de la
   * persona: se prefiere una pista en ese idioma.
   */
  z.object({
    type: z.literal('isolated/set-active'),
    active: z.boolean(),
    lang: z.string().min(2).max(35),
  }),
  /** La traducción local no puede con el par: usar la traducción automática de YouTube. */
  z.object({
    type: z.literal('isolated/youtube-translate'),
    videoId: VideoIdSchema,
    lang: z.string().min(2).max(35),
  }),
  /** Modo solo audio: calidad mínima con la pestaña oculta (true) o la de antes (false). */
  z.object({ type: z.literal('isolated/set-low-quality'), low: z.boolean() }),
  /** Archivo de subtítulos para el vídeo `videoId` (prompt 9); null lo quita. */
  z.object({
    type: z.literal('isolated/subtitle-file'),
    videoId: VideoIdSchema,
    file: SubtitleFilePayloadSchema.nullable(),
  }),
]);
export type ToMain = z.infer<typeof ToMainSchema>;

const HandshakeSchema = z.object({
  ns: z.literal(BRIDGE_NS),
  dir: z.literal('to-main'),
  kind: z.literal('handshake'),
  nonce: z.string().min(16),
});
const HelloSchema = z.object({
  ns: z.literal(BRIDGE_NS),
  dir: z.literal('to-isolated'),
  kind: z.literal('hello'),
});
const EnvelopeSchema = z.object({
  ns: z.literal(BRIDGE_NS),
  dir: z.enum(['to-main', 'to-isolated']),
  kind: z.literal('msg'),
  nonce: z.string(),
  msg: z.unknown(),
});

type Logger = Pick<Console, 'warn' | 'debug'>;

export interface BridgeWindow {
  postMessage(message: unknown, targetOrigin: string): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  location: { origin: string };
}

export interface Bridge<Out> {
  send(msg: Out): void;
  dispose(): void;
}

function fromSameWindow(win: BridgeWindow, event: MessageEvent): boolean {
  // event.source es null en algunos entornos de test; el origin siempre se comprueba.
  return (event.source === win || event.source === null) && event.origin === win.location.origin;
}

/** Valida un sobre con nonce y devuelve el mensaje, o undefined si no es para nosotros. */
export function openEnvelope<T>(
  data: unknown,
  dir: 'to-main' | 'to-isolated',
  nonce: string | undefined,
  schema: z.ZodType<T>,
  logger?: Logger,
): T | undefined {
  const env = EnvelopeSchema.safeParse(data);
  if (!env.success || env.data.dir !== dir) return undefined;
  if (!nonce || env.data.nonce !== nonce) {
    logger?.warn('[Lee YouTube bridge] nonce incorrecto, mensaje descartado');
    return undefined;
  }
  const msg = schema.safeParse(env.data.msg);
  if (!msg.success) {
    logger?.warn('[Lee YouTube bridge] mensaje inválido descartado', msg.error.issues);
    return undefined;
  }
  return msg.data;
}

export function createNonce(): string {
  return crypto.randomUUID();
}

/** Lado content script (isolated world). */
export function createIsolatedBridge(
  win: BridgeWindow,
  nonce: string,
  onMessage: (msg: ToIsolated) => void,
  logger: Logger = console,
): Bridge<ToMain> {
  const origin = win.location.origin;
  const handshake = () =>
    win.postMessage({ ns: BRIDGE_NS, dir: 'to-main', kind: 'handshake', nonce }, origin);

  const listener = (event: MessageEvent) => {
    if (!fromSameWindow(win, event)) return;
    if (HelloSchema.safeParse(event.data).success) return handshake();
    const msg = openEnvelope(event.data, 'to-isolated', nonce, ToIsolatedSchema, logger);
    if (msg) onMessage(msg);
  };
  win.addEventListener('message', listener);
  handshake();

  return {
    send: (msg) =>
      win.postMessage({ ns: BRIDGE_NS, dir: 'to-main', kind: 'msg', nonce, msg }, origin),
    dispose: () => win.removeEventListener('message', listener),
  };
}

/** Lado MAIN world. `onReady` se llama una vez, tras aceptar el handshake. */
export function createMainBridge(
  win: BridgeWindow,
  onMessage: (msg: ToMain, bridge: Bridge<ToIsolated>) => void,
  onReady: (bridge: Bridge<ToIsolated>) => void,
  logger: Logger = console,
): Bridge<ToIsolated> {
  const origin = win.location.origin;
  let nonce: string | undefined;
  const queue: ToIsolated[] = [];

  const post = (msg: ToIsolated, n: string) =>
    win.postMessage({ ns: BRIDGE_NS, dir: 'to-isolated', kind: 'msg', nonce: n, msg }, origin);

  const bridge: Bridge<ToIsolated> = {
    send(msg) {
      if (nonce) post(msg, nonce);
      else queue.push(msg);
    },
    dispose: () => win.removeEventListener('message', listener),
  };

  const listener = (event: MessageEvent) => {
    if (!fromSameWindow(win, event)) return;
    if (!nonce) {
      const hs = HandshakeSchema.safeParse(event.data);
      if (!hs.success) return;
      nonce = hs.data.nonce; // solo el primer handshake cuenta
      for (const m of queue.splice(0)) post(m, nonce);
      onReady(bridge);
      return;
    }
    const msg = openEnvelope(event.data, 'to-main', nonce, ToMainSchema, logger);
    if (msg) onMessage(msg, bridge);
  };
  win.addEventListener('message', listener);
  win.postMessage({ ns: BRIDGE_NS, dir: 'to-isolated', kind: 'hello' }, origin);
  return bridge;
}
