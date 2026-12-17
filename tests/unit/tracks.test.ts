import { describe, expect, it } from 'vitest';
import {
  chooseTrack,
  playerResponseVideoId,
  tracksFromPlayerResponse,
} from '@/lib/subtitles/tracks';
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
});
