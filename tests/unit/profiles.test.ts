import { describe, expect, it } from 'vitest';
import {
  effectiveSettings,
  profileFromSettings,
  removeProfilePatch,
  routePatch,
  shouldRead,
  touchesProfile,
  withChannelProfile,
} from '@/lib/settings/profiles';
import { type ChannelProfile, DEFAULT_SETTINGS, type Settings } from '@/lib/settings/schema';

const profile: ChannelProfile = {
  name: 'Cocina',
  voiceByLang: { es: 'neural:es_ES-davefx-medium' },
  speed: 1.5,
  translate: { enabled: true, target: 'es' },
  updatedAt: 1,
};
const base = (over: Partial<Settings> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  voiceByLang: { es: 'sistema' },
  channelProfiles: { UC1: profile },
  ...over,
});

describe('perfiles por canal', () => {
  it('el perfil del canal manda sobre voz, velocidad y traducción', () => {
    const s = withChannelProfile(base(), 'UC1');
    expect(s.voiceByLang).toEqual(profile.voiceByLang);
    expect(s.speed).toBe(1.5);
    expect(s.translate).toEqual({ enabled: true, target: 'es' });
    expect(s.volume).toBe(DEFAULT_SETTINGS.volume);
  });

  it('sin perfil (u otro canal) se usan los ajustes generales', () => {
    const s = base();
    expect(withChannelProfile(s, 'UC9')).toBe(s);
    expect(withChannelProfile(s, undefined)).toBe(s);
  });

  it('un perfil parcial solo cambia lo que guarda', () => {
    const s = withChannelProfile(
      base({ channelProfiles: { UC1: { name: 'x', speed: 2, updatedAt: 0 } } }),
      'UC1',
    );
    expect(s.speed).toBe(2);
    expect(s.voiceByLang).toEqual({ es: 'sistema' });
  });

  it('«solo con CC»: calla con CC apagado, lee con CC encendido', () => {
    const s = base({ ccOnly: true });
    expect(shouldRead(s, { captionsOn: false })).toBe(false);
    expect(shouldRead(s, { captionsOn: true })).toBe(true);
    expect(shouldRead(base(), { captionsOn: false })).toBe(true);
    expect(shouldRead(base({ enabled: false, ccOnly: true }), { captionsOn: true })).toBe(false);
    expect(effectiveSettings(s, { captionsOn: false }).enabled).toBe(false);
  });

  it('crear un perfil copia lo que se está usando', () => {
    const p = profileFromSettings(base({ speed: 1.25, channelProfiles: {} }), 'UC2', 'Música', 42);
    expect(p).toEqual({
      name: 'Música',
      voiceByLang: { es: 'sistema' },
      speed: 1.25,
      translate: DEFAULT_SETTINGS.translate,
      updatedAt: 42,
    });
  });

  it('con perfil, los cambios de voz y velocidad van al perfil; el resto, a los generales', () => {
    const patch = routePatch(base(), 'UC1', { speed: 0.75, volume: 0.5 }, 7);
    expect(patch.volume).toBe(0.5);
    expect(patch.speed).toBeUndefined();
    expect(patch.channelProfiles?.UC1).toEqual({ ...profile, speed: 0.75, updatedAt: 7 });
  });

  it('la traducción parcial se completa con la del perfil', () => {
    const patch = routePatch(base(), 'UC1', { translate: { target: 'fr' } }, 7);
    expect(patch.channelProfiles?.UC1?.translate).toEqual({ enabled: true, target: 'fr' });
  });

  it('sin perfil, el cambio va tal cual a los ajustes generales', () => {
    expect(routePatch(base(), 'UC9', { speed: 2 })).toEqual({ speed: 2 });
    expect(routePatch(base(), 'UC1', { volume: 0.2 })).toEqual({ volume: 0.2 });
  });

  it('borrar un perfil deja los demás', () => {
    const s = base({ channelProfiles: { UC1: profile, UC2: profile } });
    expect(removeProfilePatch(s, 'UC1')).toEqual({ channelProfiles: { UC2: profile } });
  });

  it('solo voz, velocidad y traducción se pueden recordar por canal', () => {
    expect(touchesProfile({ speed: 1 })).toBe(true);
    expect(touchesProfile({ translate: { enabled: true } })).toBe(true);
    expect(touchesProfile({ volume: 1 })).toBe(false);
  });
});
