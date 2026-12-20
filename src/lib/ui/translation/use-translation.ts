import { useCallback, useEffect, useState } from 'preact/hooks';
import { jobId, runOffscreenJob } from '../../offscreen/client';
import { globalTranslator } from '../../translation/chrome-translator';
import { baseLang, sameLang } from '../../translation/langs';
import { TranslateChunkSchema, type TranslatePayload } from '../../translation/protocol';
import { onUiMessage } from '../ui-events';

export type TranslationStatus =
  | { kind: 'idle' }
  | { kind: 'same' }
  | { kind: 'checking' }
  | { kind: 'ready'; providerId: string }
  | { kind: 'downloadable'; providerId: string }
  | { kind: 'downloading'; progress: number }
  | { kind: 'unsupported' }
  | { kind: 'error' };

async function job(payload: TranslatePayload, onChunk: (c: unknown) => void) {
  await runOffscreenJob({ kind: 'translate', id: jobId('ui'), payload }, { onChunk });
}

/**
 * Estado de la traducción local del par `from → to` (null = idioma de origen desconocido),
 * al día con el avance de descarga que difunde el offscreen.
 */
export function useTranslationStatus(from: string | null, to: string) {
  const [status, setStatus] = useState<TranslationStatus>({ kind: 'idle' });

  const check = useCallback(() => {
    if (!from) return setStatus({ kind: 'idle' });
    if (sameLang(from, to)) return setStatus({ kind: 'same' });
    setStatus({ kind: 'checking' });
    job({ op: 'status', from, to }, (raw) => {
      const c = TranslateChunkSchema.safeParse(raw);
      if (!c.success || c.data.kind !== 'status') return;
      const { providerId, availability, download } = c.data;
      if (download) setStatus({ kind: 'downloading', progress: download.progress });
      else if (availability === 'no' || !providerId) setStatus({ kind: 'unsupported' });
      else setStatus({ kind: availability, providerId });
    }).catch(() => setStatus({ kind: 'error' }));
  }, [from, to]);

  useEffect(() => {
    check();
    if (!from) return;
    return onUiMessage('ui/translation-progress', ({ progress: p }) => {
      if (p.from !== baseLang(from) || p.to !== baseLang(to)) return;
      if (p.phase === 'downloading') setStatus({ kind: 'downloading', progress: p.progress });
      else if (p.phase === 'ready') setStatus({ kind: 'ready', providerId: p.providerId });
      else setStatus({ kind: 'error' });
    });
  }, [from, to, check]);

  /**
   * Descarga el paquete. Llamar desde el clic: la Translator API de Chrome solo descarga con un
   * gesto del usuario, y el offscreen no lo tiene; por eso se intenta primero aquí mismo. Si no
   * hay Translator API (o no tiene el par), descarga el respaldo Bergamot en el offscreen.
   */
  const prepare = useCallback(() => {
    if (!from || sameLang(from, to)) return;
    const api = globalTranslator();
    const viaOffscreen = () =>
      job({ op: 'prepare', from, to }, (raw) => {
        const c = TranslateChunkSchema.safeParse(raw);
        if (!c.success) return;
        if (c.data.kind === 'progress') {
          const p = c.data.progress;
          if (p.phase === 'downloading') setStatus({ kind: 'downloading', progress: p.progress });
        } else if (c.data.kind === 'status' && c.data.providerId) {
          setStatus({ kind: 'ready', providerId: c.data.providerId });
        } else if (c.data.kind === 'unsupported') setStatus({ kind: 'unsupported' });
      }).catch(() => setStatus({ kind: 'error' }));
    if (!api) {
      void viaOffscreen();
      return;
    }
    const opts = { sourceLanguage: baseLang(from), targetLanguage: baseLang(to) };
    void api
      .availability(opts)
      .then(async (a) => {
        if (a === 'unavailable') return viaOffscreen();
        setStatus({ kind: 'downloading', progress: 0 });
        await api.create({
          ...opts,
          monitor: (m) =>
            m.addEventListener('downloadprogress', (e) =>
              setStatus({ kind: 'downloading', progress: Math.min(1, e.loaded) }),
            ),
        });
        setStatus({ kind: 'ready', providerId: 'chrome-translator' });
      })
      .catch(() => viaOffscreen());
  }, [from, to]);

  return { status, prepare, refresh: check };
}
