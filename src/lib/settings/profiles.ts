import type { ChannelProfile, Settings, SettingsPatch } from './schema';

/*
 * Perfiles por canal (prompt 8): voz, velocidad y traducción que se aplican solos al entrar en
 * un vídeo del canal. Los ajustes guardados no cambian: lo que se usa en la pestaña son los
 * "ajustes efectivos", calculados aquí sin efectos.
 */

/** Lo que guarda un perfil. El resto de ajustes es común a todos los canales. */
export const PROFILE_KEYS = ['voiceByLang', 'speed', 'translate'] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];

export interface ReadingContext {
  channelId?: string | undefined;
  /** El botón CC está encendido por la persona (no por la extensión). */
  captionsOn: boolean;
}

export function channelProfile(
  settings: Settings,
  channelId: string | undefined,
): ChannelProfile | undefined {
  return channelId ? settings.channelProfiles[channelId] : undefined;
}

/** Ajustes con el perfil del canal encima (sin tocar `enabled`). */
export function withChannelProfile(settings: Settings, channelId: string | undefined): Settings {
  const profile = channelProfile(settings, channelId);
  if (!profile) return settings;
  return {
    ...settings,
    ...(profile.voiceByLang ? { voiceByLang: profile.voiceByLang } : {}),
    ...(profile.speed !== undefined ? { speed: profile.speed } : {}),
    ...(profile.translate ? { translate: profile.translate } : {}),
  };
}

/** ¿Debe sonar la voz? Encendida y, con «solo con CC», con los subtítulos activos. */
export function shouldRead(settings: Settings, context: ReadingContext): boolean {
  return settings.enabled && (!settings.ccOnly || context.captionsOn);
}

/** Lo que usa la pestaña: perfil del canal y «solo con CC» aplicados. */
export function effectiveSettings(settings: Settings, context: ReadingContext): Settings {
  const profiled = withChannelProfile(settings, context.channelId);
  const enabled = shouldRead(settings, context);
  return enabled === profiled.enabled ? profiled : { ...profiled, enabled };
}

/** Perfil nuevo con lo que se está usando ahora (lo efectivo, con el perfil si ya había). */
export function profileFromSettings(
  settings: Settings,
  channelId: string,
  channelName: string,
  now = Date.now(),
): ChannelProfile {
  const current = withChannelProfile(settings, channelId);
  return {
    name: channelName.slice(0, 200),
    voiceByLang: { ...current.voiceByLang },
    speed: current.speed,
    translate: { ...current.translate },
    updatedAt: now,
  };
}

/** Patch que guarda (o actualiza) el perfil del canal. */
export function saveProfilePatch(
  settings: Settings,
  channelId: string,
  profile: ChannelProfile,
): SettingsPatch {
  return { channelProfiles: { ...settings.channelProfiles, [channelId]: profile } };
}

/** Patch que borra el perfil del canal. */
export function removeProfilePatch(settings: Settings, channelId: string): SettingsPatch {
  const { [channelId]: _removed, ...rest } = settings.channelProfiles;
  return { channelProfiles: rest };
}

/**
 * Cambio hecho desde el popup en un canal: si el canal tiene perfil, lo que es del perfil va al
 * perfil (así no cambia la voz de los demás canales); el resto, a los ajustes generales.
 */
export function routePatch(
  settings: Settings,
  channelId: string | undefined,
  patch: SettingsPatch,
  now = Date.now(),
): SettingsPatch {
  const profile = channelProfile(settings, channelId);
  if (!channelId || !profile) return patch;
  const { voiceByLang, speed, translate, ...general } = patch;
  if (voiceByLang === undefined && speed === undefined && translate === undefined) return patch;
  const current = withChannelProfile(settings, channelId);
  const updated: ChannelProfile = {
    ...profile,
    ...(voiceByLang !== undefined ? { voiceByLang } : {}),
    ...(speed !== undefined ? { speed } : {}),
    ...(translate !== undefined ? { translate: { ...current.translate, ...translate } } : {}),
    updatedAt: now,
  };
  return { ...general, ...saveProfilePatch(settings, channelId, updated) };
}

/** ¿El patch cambia algo que se puede recordar por canal? (para ofrecer «Recordar»). */
export function touchesProfile(patch: SettingsPatch): boolean {
  return PROFILE_KEYS.some((key) => patch[key] !== undefined);
}
