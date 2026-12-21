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
 * Pista por defecto (el idioma preferido es el de la persona):
 *  1. manual en el idioma preferido;
 *  2. automática en el idioma preferido;
 *  3. manual en el idioma hablado (el de la pista automática);
 *  4. la automática;
 *  5. la primera manual.
 * Si no está en el idioma preferido, se traduce después (traducción local o la de YouTube).
 */
export function chooseTrack(tracks: Track[], preferredLang?: string): Track | undefined {
  const manual = tracks.filter((t) => t.kind === 'manual');
  const automatic = tracks.filter((t) => t.kind === 'auto');
  const auto = automatic[0];
  const inLang = (list: Track[], lang: string) => list.find((t) => base(t.lang) === base(lang));
  const preferred = preferredLang
    ? (inLang(manual, preferredLang) ?? inLang(automatic, preferredLang))
    : undefined;
  return preferred ?? (auto ? inLang(manual, auto.lang) : undefined) ?? auto ?? manual[0];
}

/**
 * La misma pista traducida por YouTube a `lang` (prompt 11), o undefined si YouTube no la
 * traduce o ya está en ese idioma.
 */
export function youtubeTranslation(track: Track, lang: string): Track | undefined {
  if (!track.isTranslatable || track.translatedFrom || base(track.lang) === base(lang)) {
    return undefined;
  }
  return {
    id: `${track.id}>${lang}`,
    lang,
    label: track.label,
    kind: track.kind,
    isTranslatable: false,
    translatedFrom: track.lang,
  };
}

/** ¿Las dos pistas son la misma? (mismo idioma y tipo). */
export function sameTrack(a: { lang: string; kind: string }, b: { lang: string; kind: string }) {
  return a.lang === b.lang && a.kind === b.kind;
}
