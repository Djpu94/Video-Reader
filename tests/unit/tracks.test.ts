import { describe, expect, it } from 'vitest';
import type { Track } from '@/lib/contracts';
import {
  chooseTrack,
  playerResponseVideoId,
  tracksFromPlayerResponse,
  youtubeTranslation,
} from '@/lib/subtitles/tracks';
import { readingLangFor, sameYoutubeLang, youtubeLangCode } from '@/lib/translation/langs';
import { fixtureJson } from './fixtures';

const multi = () => fixtureJson('player-response-multi.json');

describe('tracksFromPlayerResponse', () => {
  it('lista todas las pistas con id (vssId), idioma, etiqueta y tipo', () => {
    const tracks = tracksFromPlayerResponse(multi());
    expect(tracks).toHaveLength(6);
    expect(tracks[0]).toEqual({
      id: '.en',
      lang: 'en',
      label: 'English',
      kind: 'manual',
      isTranslatable: true,
    });
    expect(tracks[1]).toMatchObject({
      id: 'a.en',
      kind: 'auto',
      label: 'English (auto-generated)',
    });
    expect(tracks[5]).toMatchObject({ id: '.es-419', label: 'Spanish (Latin America)' }); // runs
    expect(playerResponseVideoId(multi())).toBe('dQw4w9WgXcQ');
  });

  it('devuelve [] sin subtítulos o con datos irreconocibles', () => {
    expect(tracksFromPlayerResponse({ videoDetails: { videoId: 'x' } })).toEqual([]);
    expect(tracksFromPlayerResponse(null)).toEqual([]);
    expect(tracksFromPlayerResponse('nope')).toEqual([]);
  });
});

describe('chooseTrack', () => {
  const tracks = tracksFromPlayerResponse(multi());
  it('prefiere la manual del idioma preferido', () => {
    expect(chooseTrack(tracks, 'es')?.id).toBe('.es-419');
    expect(chooseTrack(tracks, 'pt')?.id).toBe('.pt-BR');
  });
  it('sin preferencia: la manual del idioma hablado (el de la pista automática)', () => {
    expect(chooseTrack(tracks)?.id).toBe('.en');
    expect(chooseTrack(tracks, 'ko')?.id).toBe('.en');
  });
  it('si solo hay automática, la automática; si no, la primera manual', () => {
    expect(chooseTrack(tracks.filter((t) => t.kind === 'auto'))?.id).toBe('a.en');
    expect(chooseTrack(tracks.filter((t) => t.lang === 'ja' || t.lang === 'de-DE'))?.id).toBe(
      '.de-DE',
    );
    expect(chooseTrack([])).toBeUndefined();
  });
  it('sin manual en el idioma de la persona, la automática en ese idioma', () => {
    const auto = (lang: string): Track => ({
      id: `a.${lang}`,
      lang,
      label: lang,
      kind: 'auto',
      isTranslatable: true,
    });
    const manualEn: Track = { ...auto('en'), id: '.en', kind: 'manual' };
    expect(chooseTrack([manualEn, auto('en'), auto('es')], 'es')?.id).toBe('a.es');
    // Sin pista en francés: la del idioma hablado (se traduce después).
    expect(chooseTrack([manualEn, auto('es')], 'fr')?.id).toBe('a.es');
  });
});

describe('youtubeTranslation', () => {
  const EN: Track = {
    id: 'a.en',
    lang: 'en',
    label: 'English',
    kind: 'auto',
    isTranslatable: true,
  };
  it('la misma pista traducida al idioma pedido', () => {
    expect(youtubeTranslation(EN, 'es')).toEqual({
      id: 'a.en>es',
      lang: 'es',
      label: 'English',
      kind: 'auto',
      isTranslatable: false,
      translatedFrom: 'en',
    });
  });
  it('no traduce si YouTube no lo permite, ya está en ese idioma o ya es una traducción', () => {
    expect(youtubeTranslation({ ...EN, isTranslatable: false }, 'es')).toBeUndefined();
    expect(youtubeTranslation(EN, 'en-GB')).toBeUndefined();
    const translated = youtubeTranslation(EN, 'es');
    expect(translated && youtubeTranslation(translated, 'fr')).toBeUndefined();
  });
});

describe('idiomas de lectura', () => {
  it('el idioma de Chrome, sea cual sea; el chino distingue escritura', () => {
    expect(readingLangFor('pt-BR')).toBe('pt');
    expect(readingLangFor('fr')).toBe('fr');
    expect(readingLangFor('zh-TW')).toBe('zh-Hant');
    expect(readingLangFor('zh-CN')).toBe('zh-Hans');
  });
  it('códigos antiguos de YouTube (iw = he)', () => {
    expect(youtubeLangCode('he')).toBe('iw');
    expect(youtubeLangCode('es')).toBe('es');
    expect(sameYoutubeLang('iw', 'he')).toBe(true);
  });
});
