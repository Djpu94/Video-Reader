import type { Payload } from '../messaging/bus';
import { createRouter } from '../messaging/bus';
import type { MessageTypeFor } from '../messaging/protocol';

/*
 * Un solo router "ui" por página que reparte las difusiones del SW/offscreen entre quien se
 * suscriba (estado de la pestaña, avance de descargas...).
 */

type UiType = MessageTypeFor<'ui'>;
type Listener<K extends UiType> = (payload: Payload<K>) => void;

const listeners = new Map<UiType, Set<Listener<UiType>>>();
let listening = false;

function dispatch<K extends UiType>(type: K) {
  return (payload: Payload<K>) => {
    for (const l of listeners.get(type) ?? []) (l as Listener<K>)(payload);
    return null;
  };
}

function ensureRouter() {
  if (listening) return;
  listening = true;
  createRouter('ui', {
    'ui/tab-video-changed': dispatch('ui/tab-video-changed'),
    'ui/tab-channel-changed': dispatch('ui/tab-channel-changed'),
    'ui/subtitles-state': dispatch('ui/subtitles-state'),
    'ui/playback-state': dispatch('ui/playback-state'),
    'ui/translation-progress': dispatch('ui/translation-progress'),
    'ui/transcript-changed': dispatch('ui/transcript-changed'),
    'ui/speech-word': dispatch('ui/speech-word'),
  }).listen();
}

export function onUiMessage<K extends UiType>(type: K, listener: Listener<K>): () => void {
  ensureRouter();
  let set = listeners.get(type);
  if (!set) {
    set = new Set();
    listeners.set(type, set);
  }
  set.add(listener as Listener<UiType>);
  return () => set.delete(listener as Listener<UiType>);
}
