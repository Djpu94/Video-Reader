import { useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { Voice } from '@/lib/contracts';
import { t } from '@/lib/i18n';
import { notifyTab, sendToTab } from '@/lib/messaging/bus';
import {
  channelProfile,
  profileFromSettings,
  removeProfilePatch,
  routePatch,
  saveProfilePatch,
  touchesProfile,
  withChannelProfile,
} from '@/lib/settings/profiles';
import type { SettingsPatch } from '@/lib/settings/schema';
import { Toast, useToast } from '@/lib/ui/components';
import { TranslateSection } from '@/lib/ui/translation/TranslateSection';
import { type UpdateOptions, useSettings } from '@/lib/ui/use-settings';
import { useTabState } from '@/lib/ui/use-tab-state';
import { DubbingSection } from '@/lib/ui/voice/DubbingSection';
import { chooseVoice, toggleFavorite } from '@/lib/ui/voice/model';
import { useNeuralVoices } from '@/lib/ui/voice/use-neural-voices';
import { autoVoiceId, playSample, useVoices } from '@/lib/ui/voice/use-voices';
import { VoicePicker } from '@/lib/ui/voice/VoicePicker';
import {
  type PopupProfile,
  PopupView,
  type QuickLink,
  readingLang,
  trackLanguage,
} from './PopupView';

const LINKS: Record<QuickLink, string> = {
  transcript: browser.runtime.getURL('/sidepanel.html'),
  voice: browser.runtime.getURL('/options.html#voz'),
  sync: browser.runtime.getURL('/options.html#sync'),
  shortcuts: 'chrome://extensions/shortcuts',
};

export function App() {
  const { settings: stored, update: save } = useSettings();
  const tab = useTabState();
  const channel = tab.videoId ? tab.channel : undefined;
  // Lo que se ve es lo que suena en este canal: con su perfil, si lo tiene.
  const settings = stored && withChannelProfile(stored, channel?.channelId);
  const hasProfile = Boolean(stored && channelProfile(stored, channel?.channelId));
  const [offer, setOffer] = useState(false);
  const update = (patch: SettingsPatch, opts?: UpdateOptions) => {
    if (!stored) return Promise.resolve();
    if (channel && !hasProfile && touchesProfile(patch)) setOffer(true);
    return save(routePatch(stored, channel?.channelId, patch), opts);
  };
  const profile: PopupProfile | undefined = channel && {
    channelName: channel.channelName,
    active: hasProfile,
    offer,
  };
  const systemVoices = useVoices();
  const neural = useNeuralVoices();
  const voices = systemVoices && [...systemVoices, ...neural.voices];
  // En el popup no se borran voces (eso va en opciones); cerrarlo cancela una descarga.
  const { onRemove: _removeInOptions, ...neuralControls } = neural.controls;
  const toast = useToast();
  const [pickerLang, setPickerLang] = useState<string | null>(null);
  const lang = readingLang(tab.subtitles, settings);
  const hasSubtitles = tab.subtitles?.status === 'ready' && Boolean(tab.videoId);

  const sample = (voice: Voice | undefined, sampleLang: string) => {
    if (!settings) return;
    playSample(voice?.lang ?? sampleLang, voice?.id, settings).catch(() =>
      toast.show(t('voice.sampleError'), 'error'),
    );
  };

  return (
    <>
      <PopupView
        settings={settings}
        tab={tab}
        voices={voices}
        autoVoiceId={autoVoiceId(lang)}
        onUpdate={(patch, opts) => void update(patch, opts)}
        profile={profile}
        onRememberProfile={() => {
          if (!stored || !channel) return;
          const created = profileFromSettings(stored, channel.channelId, channel.channelName);
          void save(saveProfilePatch(stored, channel.channelId, created));
          setOffer(false);
          toast.show(t('profile.saved', { name: channel.channelName }));
        }}
        onForgetProfile={() => {
          if (stored && channel) void save(removeProfilePatch(stored, channel.channelId));
        }}
        onEnableCc={async () => {
          if (tab.tabId == null) return;
          // El aviso del popup se actualiza solo con el nuevo estado; un fallo aquí no se muestra.
          await sendToTab(tab.tabId, { type: 'content/enable-cc' }).catch(() => {});
        }}
        onSelectTrack={(trackId) => {
          if (tab.tabId == null) return;
          notifyTab(tab.tabId, { type: 'content/select-track', trackId });
        }}
        onSample={sample}
        onOpenVoicePicker={setPickerLang}
        translate={
          settings && (
            <TranslateSection
              settings={settings}
              update={(patch) => void update(patch)}
              from={hasSubtitles ? trackLanguage(tab.subtitles) : null}
            />
          )
        }
        dubbing={
          settings && (
            <DubbingSection
              settings={settings}
              update={(patch) => void update(patch)}
              lang={lang}
              neural={neural}
            />
          )
        }
        links={LINKS}
        onOpenLink={(link) => {
          if (link === 'transcript') openTranscriptPanel(tab.tabId);
          else void browser.tabs.create({ url: LINKS[link] });
          window.close();
        }}
      />
      {settings && voices && (
        <VoicePicker
          open={pickerLang !== null}
          onClose={() => setPickerLang(null)}
          settings={settings}
          voices={voices}
          lang={pickerLang ?? lang}
          onChoose={(l, v) => void update(chooseVoice(settings, l, v.id))}
          onToggleFavorite={(l, v) => void update(toggleFavorite(settings, l, v.id))}
          onSample={(v) => sample(v, v.lang)}
          neural={neuralControls}
        />
      )}
      <Toast message={toast.message} />
    </>
  );
}

/**
 * Abre el panel lateral de la transcripción. Debe llamarse en el mismo gesto del clic (Chrome
 * no abre el panel después de un await).
 */
function openTranscriptPanel(tabId: number | null | undefined) {
  if (tabId == null) {
    void browser.tabs.create({ url: LINKS.transcript });
    return;
  }
  browser.sidePanel
    .open({ tabId })
    .catch((error: unknown) => console.warn('[Lee YouTube] no se pudo abrir el panel', error));
}
