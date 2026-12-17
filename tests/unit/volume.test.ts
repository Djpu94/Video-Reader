import { describe, expect, it } from 'vitest';
import { VolumeController } from '@/lib/playback/volume';
import { FakeMedia } from './playback-fakes';

describe('VolumeController', () => {
  it('ducking al 30 % y restauración exacta', () => {
    const media = new FakeMedia();
    media.volume = 0.73;
    const v = new VolumeController(media, { ducking: true, dubbing: false });
    v.setSpeaking(true);
    expect(media.volume).toBeCloseTo(0.219);
    v.setSpeaking(false);
    expect(media.volume).toBe(0.73);
    v.setSpeaking(true);
    v.restore();
    expect(media.volume).toBe(0.73);
    v.setSpeaking(false); // ya no controla nada
    expect(media.volume).toBe(0.73);
  });

  it('si el usuario cambia el volumen o el mute, ese pasa a ser el original', () => {
    const media = new FakeMedia();
    const v = new VolumeController(media, { ducking: true, dubbing: false });
    v.setSpeaking(true);
    media.volume = 0.5; // el usuario sube el volumen con la voz hablando
    expect(media.volume).toBeCloseTo(0.15);
    v.setSpeaking(false);
    expect(media.volume).toBe(0.5);
    media.muted = true;
    v.restore();
    expect(media.volume).toBe(0.5);
    expect(media.muted).toBe(true);
  });

  it('doblaje: silencio mientras está activo; sin ducking no toca el volumen', () => {
    const media = new FakeMedia();
    const v = new VolumeController(media, { ducking: false, dubbing: true });
    expect(media.muted).toBe(true);
    v.setOptions({ dubbing: false });
    expect(media.muted).toBe(false);
    v.setSpeaking(true);
    expect(media.volume).toBe(0.8);
    v.restore();
    expect(media).toMatchObject({ volume: 0.8, muted: false });
  });
});
