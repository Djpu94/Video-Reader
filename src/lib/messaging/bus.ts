import { browser } from 'wxt/browser';
import {
  type BusErrorCode,
  isMessageType,
  MESSAGES,
  type MessageOf,
  MessageSchema,
  type MessageTarget,
  type MessageType,
  type MessageTypeFor,
  type ResponseEnvelope,
  ResponseEnvelopeSchema,
  type ResponseOf,
  targetOf,
} from './protocol';

/** Información mínima del remitente (subset de chrome.runtime.MessageSender). */
export interface Sender {
  tab?: { id?: number | undefined } | undefined;
  frameId?: number | undefined;
  url?: string | undefined;
  id?: string | undefined;
}

export interface BusLogger {
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

const LOG_PREFIX = '[Lee YouTube bus]';

export class BusError extends Error {
  constructor(
    readonly code: BusErrorCode | 'invalid-response' | 'no-receiver',
    message: string,
  ) {
    super(message);
    this.name = 'BusError';
  }
}

export type Payload<K extends MessageType> = Omit<MessageOf<K>, 'type'>;
type MaybePromise<T> = T | Promise<T>;

export type Handlers<T extends MessageTarget> = {
  [K in MessageTypeFor<T>]: (payload: Payload<K>, sender: Sender) => MaybePromise<ResponseOf<K>>;
};

export interface Router {
  /**
   * Procesa un mensaje crudo. Devuelve `undefined` si no es para este contexto (otro router
   * responderá), o la promesa del sobre de respuesta. Nunca lanza.
   */
  handle(raw: unknown, sender: Sender): Promise<ResponseEnvelope> | undefined;
  /** Se engancha a runtime.onMessage. Devuelve la función para soltarse. */
  listen(): () => void;
}

function describe(raw: unknown): string {
  try {
    return JSON.stringify(raw)?.slice(0, 300) ?? String(raw);
  } catch {
    return String(raw);
  }
}

/** Crea el router de un contexto: valida con Zod cada mensaje dirigido a él. */
export function createRouter<T extends MessageTarget>(
  target: T,
  handlers: Handlers<T>,
  logger: BusLogger = console,
): Router {
  const fail = (code: BusErrorCode, message: string): ResponseEnvelope => ({
    ok: false,
    error: { code, message },
  });

  const handle: Router['handle'] = (raw, sender) => {
    const type =
      typeof raw === 'object' && raw !== null && 'type' in raw && typeof raw.type === 'string'
        ? raw.type
        : undefined;

    // Sin "type" legible: no sabemos a quién iba; lo registra solo el SW para no duplicar logs.
    if (type === undefined) {
      if (target === 'background') {
        logger.warn(LOG_PREFIX, 'mensaje sin type rechazado', describe(raw));
        return Promise.resolve(fail('invalid-message', 'Falta el campo "type"'));
      }
      return undefined;
    }
    if (targetOf(type) !== target) return undefined;

    if (!isMessageType(type)) {
      logger.warn(LOG_PREFIX, `tipo desconocido en ${target}:`, type);
      return Promise.resolve(fail('unknown-type', `Tipo desconocido: ${type}`));
    }

    const parsed = MessageSchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`)
        .join('; ');
      logger.warn(LOG_PREFIX, `mensaje inválido ${type} rechazado:`, issues, describe(raw));
      return Promise.resolve(fail('invalid-message', issues));
    }

    const { type: _type, ...payload } = parsed.data;
    const handler = (handlers as Record<string, (p: unknown, s: Sender) => unknown>)[type];
    if (!handler) {
      logger.warn(LOG_PREFIX, `sin handler para ${type}`);
      return Promise.resolve(fail('unknown-type', `Sin handler: ${type}`));
    }

    return (async (): Promise<ResponseEnvelope> => {
      try {
        const result = await handler(payload, sender);
        return { ok: true, data: result ?? null };
      } catch (error) {
        logger.error(LOG_PREFIX, `handler ${type} falló`, error);
        return fail('handler-error', error instanceof Error ? error.message : String(error));
      }
    })();
  };

  return {
    handle,
    listen() {
      const listener = (
        raw: unknown,
        sender: Sender,
        sendResponse: (response: ResponseEnvelope) => void,
      ): boolean => {
        const pending = handle(raw, sender);
        if (!pending) return false;
        void pending.then(sendResponse);
        return true; // respuesta asíncrona
      };
      browser.runtime.onMessage.addListener(listener);
      return () => browser.runtime.onMessage.removeListener(listener);
    },
  };
}

/** Valida el sobre y los datos de la respuesta. */
export function unwrapResponse<K extends MessageType>(type: K, raw: unknown): ResponseOf<K> {
  if (raw === undefined) throw new BusError('no-receiver', `Nadie respondió a ${type}`);
  const envelope = ResponseEnvelopeSchema.safeParse(raw);
  if (!envelope.success) throw new BusError('invalid-response', `Respuesta mal formada a ${type}`);
  if (!envelope.data.ok) throw new BusError(envelope.data.error.code, envelope.data.error.message);
  const parsed = MESSAGES[type].response.safeParse(envelope.data.data);
  if (!parsed.success) throw new BusError('invalid-response', `Respuesta inválida a ${type}`);
  return parsed.data as ResponseOf<K>;
}

type RuntimeType = MessageTypeFor<'background' | 'offscreen' | 'ui'>;

/** Envía a SW, offscreen o páginas de UI (runtime.sendMessage). */
export async function sendMessage<K extends RuntimeType>(
  message: MessageOf<K>,
): Promise<ResponseOf<K>> {
  const raw: unknown = await browser.runtime.sendMessage(message);
  return unwrapResponse(message.type, raw);
}

/**
 * Envío sin respuesta esperada (difusión a popup/opciones, avisos al SW). Que no haya nadie
 * escuchando es normal (popup cerrado, SW dormido): el fallo se registra en debug y se olvida.
 */
export function notify<K extends RuntimeType>(message: MessageOf<K>): void {
  sendMessage(message).catch((error: unknown) => logUndelivered(message.type, error));
}

/** Como `notify`, hacia el content script de una pestaña (puede no ser YouTube). */
export function notifyTab<K extends MessageTypeFor<'content'>>(
  tabId: number,
  message: MessageOf<K>,
): void {
  sendToTab(tabId, message).catch((error: unknown) => logUndelivered(message.type, error));
}

function logUndelivered(type: MessageType, error: unknown): void {
  console.debug(LOG_PREFIX, `${type} sin receptor`, error instanceof Error ? error.message : error);
}

/** Envía al content script de una pestaña (desde SW o UI). */
export async function sendToTab<K extends MessageTypeFor<'content'>>(
  tabId: number,
  message: MessageOf<K>,
  frameId = 0,
): Promise<ResponseOf<K>> {
  const raw: unknown = await browser.tabs.sendMessage(tabId, message, { frameId });
  return unwrapResponse(message.type, raw);
}
