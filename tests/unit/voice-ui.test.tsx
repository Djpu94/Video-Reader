import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatOffset, formatSpeed, sampleText, t } from '@/lib/i18n';
import {
  chooseVoice,
  effectiveVoice,
  languagesOf,
  toggleFavorite,
  withLang,
} from '@/lib/ui/voice/model';
import { VoiceList } from '@/lib/ui/voice/VoiceList';
import { settings, VOICES } from './ui-fixtures';

afterEach(cleanup);

describe('modelo de voces', () => {
  it('la voz efectiva: elegida > favorita > automática del sistema', () => {
    expect(effectiveVoice(VOICES, settings(), 'es', 'v-jorge')).toMatchObject({
      voice: { id: 'v-jorge' },
      auto: true,
    });
    const fav = settings({ favoriteVoiceByLang: { es: 'v-elena' } });
    expect(effectiveVoice(VOICES, fav, 'es-MX').voice?.id).toBe('v-elena');
    const both = settings({
      voiceByLang: { es: 'v-jorge' },
      favoriteVoiceByLang: { es: 'v-elena' },
    });
    expect(effectiveVoice(VOICES, both, 'es')).toMatchObject({
      voice: { id: 'v-jorge' },
      auto: false,
    });
  });

  it('se guarda por idioma base y sustituye variantes', () => {
    expect(withLang({ 'es-ES': 'a', en: 'b' }, 'es-MX', 'c')).toEqual({ en: 'b', es: 'c' });
    expect(withLang({ es: 'a' }, 'es', undefined)).toEqual({});
    expect(chooseVoice(settings(), 'en-US', 'v-sam')).toEqual({ voiceByLang: { en: 'v-sam' } });
  });

  it('marcar favorita también la elige; desmarcar solo quita la favorita', () => {
    const s = settings({ voiceByLang: { es: 'v-jorge' } });
    expect(toggleFavorite(s, 'es', 'v-elena')).toEqual({
      favoriteVoiceByLang: { es: 'v-elena' },
      voiceByLang: { es: 'v-elena' },
    });
    const fav = settings({ favoriteVoiceByLang: { es: 'v-elena' } });
    expect(toggleFavorite(fav, 'es', 'v-elena')).toEqual({ favoriteVoiceByLang: {} });
  });

  it('idiomas ordenados por su nombre en español', () => {
    // español, francés, inglés
    expect(languagesOf(VOICES, 'fr')).toEqual(['es', 'fr', 'en']);
  });
});

describe('VoiceList (selector de voz)', () => {
  function setup(lang = 'es', favoriteId?: string) {
    const props = {
      voices: VOICES,
      lang,
      onLangChange: vi.fn(),
      chosenId: 'v-elena',
      favoriteId,
      onChoose: vi.fn(),
      onToggleFavorite: vi.fn(),
      onSample: vi.fn(),
    };
    render(<VoiceList {...props} />);
    return props;
  }

  it('filtra por idioma y permite cambiar el filtro', () => {
    const props = setup();
    const group = screen.getByRole('group', { name: 'Voces disponibles para español' });
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => (r as HTMLInputElement).value),
    ).toEqual(['v-elena', 'v-jorge']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Idioma' }), { target: { value: 'en' } });
    expect(props.onLangChange).toHaveBeenCalledWith('en');
  });

  it('elegir, oír y marcar favorita', () => {
    const props = setup('es', 'v-jorge');
    expect((screen.getByRole('radio', { name: /Elena/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Jorge/ }));
    expect(props.onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: 'v-jorge' }));
    fireEvent.click(screen.getByRole('button', { name: 'Oír una muestra de Elena' }));
    expect(props.onSample).toHaveBeenCalledWith(expect.objectContaining({ id: 'v-elena' }));
    const star = screen.getByRole('button', { name: 'Quitar Jorge de favoritas' });
    expect(star.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Marcar Elena como favorita' }));
    expect(props.onToggleFavorite).toHaveBeenCalledWith(expect.objectContaining({ id: 'v-elena' }));
  });

  it('la favorita sale primero', () => {
    setup('es', 'v-jorge');
    expect((screen.getAllByRole('radio')[0] as HTMLInputElement).value).toBe('v-jorge');
  });
});

describe('textos (t)', () => {
  it('sustituye parámetros y formatea en español', () => {
    expect(t('voice.listenLabel', { name: 'Elena' })).toBe('Oír una muestra de Elena');
    expect(formatSpeed(1.2)).toBe('1,2×');
    expect(formatSpeed(1)).toBe('1×');
    expect(formatOffset(-500)).toBe('−0,5 s');
    expect(formatOffset(1500)).toBe('+1,5 s');
    expect(sampleText('pt-BR')).toContain('legendas');
    expect(sampleText('ja')).toBe(sampleText('en'));
  });
});
