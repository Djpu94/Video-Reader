import { z } from 'zod';
import { PlaybackStateSchema } from '../contracts/playback';
import { SubtitlesStateSchema } from '../contracts/subtitles';
import {
  SpeechWordSchema,
  SubtitleFilePayloadSchema,
  TranscriptSchema,
} from '../contracts/transcript';
import { DownloadProgressSchema } from '../translation/protocol';

/*
 * Catálogo de mensajes runtime (content ↔ SW ↔ popup/opciones ↔ offscreen).
 *
 * El tipo de cada mensaje es "<destino>/<acción>". El prefijo decide qué contexto responde:
 * runtime.sendMessage llega a TODAS las páginas de la extensión, así que cada router solo
 * atiende su propio prefijo y deja pasar el resto en silencio.
 *
 * Para añadir un mensaje: una entrada aquí (petición + respuesta) y su handler en el router
 * del destino. El compilador exige el handler.
 */

export const MESSAGE_TARGETS = ['background', 'content', 'offscreen', 'ui'] as const;
export type MessageTarget = (typeof MESSAGE_TARGETS)[number];

export const VideoIdSchema = z.string().regex(/^[A-Za-z0-9_-]{11}$/, 'videoId inválido');

const Pong = <T extends MessageTarget>(target: T) =>
  z.object({ pong: z.literal(true), from: z.literal(target) });

const def = <Req extends z.ZodRawShape, Res extends z.ZodType>(request: Req, response: Res) => ({
  request,
  response,
});

export const MESSAGES = {
  // content → SW
  'background/content-ready': def(
    { videoId: VideoIdSchema.nullable(), url: z.string() },
    z.object({ tabId: z.number().int().nullable() }),
  ),
  'background/video-changed': def({ videoId: VideoIdSchema.nullable(), url: z.string() }, z.null()),
  /** Se supo el canal del vídeo (perfiles, prompt 8); el SW lo difunde a la UI. */
  'background/channel-changed': def({ videoId: VideoIdSchema.nullable() }, z.null()),
  /** Evento subtitles:state del content script; el SW lo difunde como ui/subtitles-state. */
  'background/subtitles-state': def({ state: SubtitlesStateSchema }, z.null()),
  /** Evento playback:state; el SW lo difunde como ui/playback-state. */
  'background/playback-state': def({ state: PlaybackStateSchema }, z.null()),
  /** La transcripción cambió (frases nuevas o traducidas); el SW lo difunde a la UI. */
  'background/transcript-changed': def(
    { videoId: VideoIdSchema.nullable(), revision: z.number().int().nonnegative() },
    z.null(),
  ),
  /** Palabra que empieza a sonar; el SW la difunde como ui/speech-word. */
  'background/speech-word': def({ word: SpeechWordSchema }, z.null()),
  /** El offscreen avisa de que tiene trabajos en curso (mantiene vivo el SW que los reenvía). */
  'background/keepalive': def({}, z.null()),
  // popup / opciones → SW
  'background/ping': def({}, Pong('background')),
  'background/get-tab-state': def(
    { tabId: z.number().int() },
    z.object({ videoId: VideoIdSchema.nullable() }),
  ),
  // SW → content (chrome.tabs.sendMessage)
  'content/get-state': def(
    {},
    z.object({
      videoId: VideoIdSchema.nullable(),
      url: z.string(),
      /** Título del vídeo (sin " - YouTube"). Opcional: añadido en el prompt 4. */
      title: z.string().optional(),
      /** Canal del vídeo (perfiles por canal, prompt 8). */
      channel: z.object({ channelId: z.string().min(1), channelName: z.string() }).optional(),
    }),
  ),
  /** Atajo "pausar": pausa o reanuda el vídeo. Responde si quedó en pausa (null = sin vídeo). */
  'content/toggle-pause': def({}, z.object({ paused: z.boolean().nullable() })),
  /** Aviso breve sobre el reproductor (respuesta a un atajo de teclado). */
  'content/announce': def({ text: z.string().min(1).max(200) }, z.null()),
  // popup → content (chrome.tabs.sendMessage)
  'content/get-subtitles-state': def({}, SubtitlesStateSchema),
  'content/select-track': def({ trackId: z.string().min(1) }, z.null()),
  'content/get-playback-state': def({}, PlaybackStateSchema),
  // panel lateral → content (prompt 7)
  /** Transcripción completa, o solo lo cambiado después de `sinceRevision`. */
  'content/get-transcript': def(
    { sinceRevision: z.number().int().nonnegative().optional() },
    TranscriptSchema,
  ),
  /** Salta el vídeo a `timeMs`; la lectura sigue desde ahí. */
  'content/seek': def({ timeMs: z.number().int().nonnegative() }, z.null()),
  /** "Activar CC por mí": enciende los subtítulos del reproductor y reintenta la carga. */
  'content/enable-cc': def({}, z.null()),
  /** Usar un archivo SRT/VTT para este vídeo (prompt 9); false si no hay vídeo. */
  'content/load-subtitle-file': def(
    { file: SubtitleFilePayloadSchema },
    z.object({ loaded: z.boolean() }),
  ),
  /** Dejar el archivo y volver a los subtítulos de YouTube. */
  'content/clear-subtitle-file': def({}, z.null()),
  // SW → offscreen
  'offscreen/ping': def({}, Pong('offscreen')),
  // SW → popup / opciones (difusión; puede no haber nadie escuchando)
  'ui/tab-video-changed': def(
    { tabId: z.number().int(), videoId: VideoIdSchema.nullable() },
    z.null(),
  ),
  'ui/tab-channel-changed': def(
    { tabId: z.number().int(), videoId: VideoIdSchema.nullable() },
    z.null(),
  ),
  'ui/subtitles-state': def({ tabId: z.number().int(), state: SubtitlesStateSchema }, z.null()),
  'ui/playback-state': def({ tabId: z.number().int(), state: PlaybackStateSchema }, z.null()),
  'ui/transcript-changed': def(
    {
      tabId: z.number().int(),
      videoId: VideoIdSchema.nullable(),
      revision: z.number().int().nonnegative(),
    },
    z.null(),
  ),
  'ui/speech-word': def({ tabId: z.number().int(), word: SpeechWordSchema }, z.null()),
  /** Avance de la descarga de un paquete/modelo de idioma (desde el offscreen). */
  'ui/translation-progress': def({ progress: DownloadProgressSchema }, z.null()),
} as const;

type Catalog = typeof MESSAGES;
export type MessageType = keyof Catalog;

type RequestShape<K extends MessageType> = Catalog[K]['request'];
/** z.infer de un objeto vacío da Record<string, never>; aquí se normaliza a un objeto sin claves. */
type PayloadOf<K extends MessageType> = [keyof RequestShape<K>] extends [never]
  ? Record<never, never>
  : z.infer<z.ZodObject<RequestShape<K>>>;

export type MessageOf<K extends MessageType> = { type: K } & PayloadOf<K>;
export type ResponseOf<K extends MessageType> = z.infer<Catalog[K]['response']>;

/** Unión discriminada de todos los mensajes. */
export type Message = { [K in MessageType]: MessageOf<K> }[MessageType];

export type TargetOf<K extends MessageType> = K extends `${infer T}/${string}` ? T : never;
export type MessageTypeFor<T extends MessageTarget> = {
  [K in MessageType]: TargetOf<K> extends T ? K : never;
}[MessageType];

const requestSchemas = Object.entries(MESSAGES).map(([type, { request }]) =>
  z.object({ type: z.literal(type), ...request }).strict(),
);

/** Esquema Zod de la unión discriminada completa (validación al recibir). */
export const MessageSchema = z.discriminatedUnion(
  'type',
  requestSchemas as unknown as [z.ZodObject, ...z.ZodObject[]],
) as unknown as z.ZodType<Message>;

export function targetOf(type: string): MessageTarget | undefined {
  const prefix = type.split('/', 1)[0];
  return (MESSAGE_TARGETS as readonly string[]).includes(prefix ?? '')
    ? (prefix as MessageTarget)
    : undefined;
}

export function isMessageType(type: string): type is MessageType {
  return Object.hasOwn(MESSAGES, type);
}

/* ---------------------------- Sobre de respuesta ---------------------------- */

export const BusErrorCodeSchema = z.enum(['invalid-message', 'unknown-type', 'handler-error']);
export type BusErrorCode = z.infer<typeof BusErrorCodeSchema>;

export const ResponseEnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: BusErrorCodeSchema, message: z.string() }),
  }),
]);
export type ResponseEnvelope = z.infer<typeof ResponseEnvelopeSchema>;
