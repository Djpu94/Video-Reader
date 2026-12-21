import { z } from 'zod';
import type { Track } from '../contracts';

/*
 * Pistas desde la respuesta del reproductor (`ytInitialPlayerResponse` o
 * `movie_player.getPlayerResponse()`): captions.playerCaptionsTracklistRenderer.captionTracks.
 */
const TextSchema = z.looseObject({
  simpleText: z.string().optional(),
  runs: z.array(z.looseObject({ text: z.string() })).optional(),
});
const CaptionTrackSchema = z.looseObject({
  baseUrl: z.string().optional(),
  name: TextSchema.optional(),
  vssId: z.string().optional(),
  languageCode: z.string().min(1),
  kind: z.string().optional(),
  isTranslatable: z.boolean().optional(),
});
const PlayerResponseSchema = z.looseObject({
  videoDetails: z
    .looseObject({
      videoId: z.string().optional(),
      channelId: z.string().optional(),
      author: z.string().optional(),
    })
    .optional(),
  captions: z
    .looseObject({
      playerCaptionsTracklistRenderer: z
        .looseObject({ captionTracks: z.array(CaptionTrackSchema).optional() })
        .optional(),
    })
    .optional(),
});

export function textOf(t: z.infer<typeof TextSchema> | undefined): string {
  return t?.simpleText ?? t?.runs?.map((r) => r.text).join('') ?? '';
}

export function playerResponseVideoId(pr: unknown): string | undefined {
  const parsed = PlayerResponseSchema.safeParse(pr);
  return parsed.success ? parsed.data.videoDetails?.videoId : undefined;
}

export interface VideoChannel {
  channelId: string;
  channelName: string;
}

/** Canal del vídeo según la respuesta del reproductor (para los perfiles por canal). */
export function playerResponseChannel(pr: unknown): VideoChannel | undefined {
  const parsed = PlayerResponseSchema.safeParse(pr);
  const details = parsed.success ? parsed.data.videoDetails : undefined;
  if (!details?.channelId) return undefined;
  return { channelId: details.channelId, channelName: details.author?.trim() || details.channelId };
}

/** Pistas de una respuesta del reproductor; [] si no tiene subtítulos o no se reconoce. */
export function tracksFromPlayerResponse(pr: unknown): Track[] {
  const parsed = PlayerResponseSchema.safeParse(pr);
  if (!parsed.success) return [];
  const raw = parsed.data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  return raw.map((t) => {
    const kind = t.kind === 'asr' ? 'auto' : 'manual';
    return {
      id: t.vssId || `${kind === 'auto' ? 'a' : ''}.${t.languageCode}`,
      lang: t.languageCode,
      label: textOf(t.name) || t.languageCode,
      kind,
      isTranslatable: t.isTranslatable ?? false,
    } satisfies Track;
  });
}

const base = (lang: string) => lang.toLowerCase().split(/[-_]/)[0] ?? lang;

/**
 * Pista por defecto:
 *  1. manual en el idioma preferido (si se indica);
 *  2. manual en el idioma hablado (el de la pista automática);
 *  3. la automática;
 *  4. la primera manual.
 */
export function chooseTrack(tracks: Track[], preferredLang?: string): Track | undefined {
  const manual = tracks.filter((t) => t.kind === 'manual');
  const auto = tracks.find((t) => t.kind === 'auto');
  const byLang = (lang: string) => manual.find((t) => base(t.lang) === base(lang));
  return (
    (preferredLang ? byLang(preferredLang) : undefined) ??
    (auto ? byLang(auto.lang) : undefined) ??
    auto ??
    manual[0]
  );
}

/** ¿Las dos pistas son la misma? (mismo idioma y tipo). */
export function sameTrack(a: { lang: string; kind: string }, b: { lang: string; kind: string }) {
  return a.lang === b.lang && a.kind === b.kind;
}
