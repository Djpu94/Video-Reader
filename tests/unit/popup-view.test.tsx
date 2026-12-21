import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PopupView, type PopupViewProps } from '@/entrypoints/popup/PopupView';
import type { PlaybackState, SubtitlesState } from '@/lib/contracts';
import { PLAYBACK, SUBTITLES, settings, VIDEO, VOICES } from './ui-fixtures';

afterEach(cleanup);

function setup(over: Partial<PopupViewProps> = {}) {
  const props: PopupViewProps = {
    settings: settings(),
    tab: { videoId: VIDEO, title: 'Mi vídeo', subtitles: SUBTITLES.ready, playback: PLAYBACK.idle },
    voices: VOICES,
    onUpdate: vi.fn(),
    onEnableCc: vi.fn(async () => {}),
    onSelectTrack: vi.fn(),
    onSample: vi.fn(),
    onOpenVoicePicker: vi.fn(),
    links: {
      transcript: 'sidepanel.html',
      voice: 'opt#voz',
      sync: 'opt#sync',
      shortcuts: 'chrome://extensions/shortcuts',
    },
    onOpenLink: vi.fn(),
    ...over,
  };
  render(<PopupView {...props} />);
  return props;
}

const withState = (subtitles: SubtitlesState | null, playback: PlaybackState | null) => ({
  tab: { videoId: VIDEO, subtitles, playback },
});

const pill = () => screen.getByTestId('status-pill');

describe('PopupView: una vista para cada estado', () => {
  it.each([
    ['loading', 'Buscando subtítulos…'],
    ['no-subtitles', 'Sin subtítulos'],
    ['capture-failed', 'Sin acceso a subtítulos'],
    ['ready', 'Listo'],
  ] as const)('subtitles:state %s', (status, label) => {
    setup(withState(SUBTITLES[status], PLAYBACK.idle));
    expect(pill().textContent).toBe(label);
    expect(document.querySelector('main')?.dataset.status).toBe(
      status === 'ready' ? 'ready' : status,
    );
  });

  it.each([
    ['reading', 'Leyendo'],
    ['paused', 'En pausa'],
    ['ad', 'Anuncio'],
    ['idle', 'Listo'],
  ] as const)('playback:state %s', (status, label) => {
    setup(withState(SUBTITLES.ready, PLAYBACK[status]));
    expect(pill().textContent).toBe(label);
  });

  it('sin vídeo: pide abrir uno', () => {
    setup({ tab: { videoId: null, subtitles: null, playback: null } });
    expect(pill().textContent).toBe('Sin vídeo');
    expect(screen.getByText('Abre un vídeo de YouTube')).toBeTruthy();
  });

  it('sin subtítulos: lo explica', () => {
    setup(withState(SUBTITLES['no-subtitles'], PLAYBACK.idle));
    expect(screen.getByText('Este vídeo no trae subtítulos')).toBeTruthy();
  });

  it('subtítulos listos: aviso discreto', () => {
    setup(withState(SUBTITLES.ready, PLAYBACK.idle));
    const notice = screen.getByTestId('notice');
    expect(notice.dataset.tone).toBe('quiet');
    expect(notice.textContent).toBe('Subtítulos listos · 142 frases · inglés');
  });

  it('anuncio: avisa de que calla', () => {
    setup(withState(SUBTITLES.ready, PLAYBACK.ad));
    expect(screen.getByText('Anuncio en curso')).toBeTruthy();
  });

  it('error de captura: "Activar CC por mí" llama a la acción', async () => {
    const props = setup(withState(SUBTITLES['capture-failed'], PLAYBACK.idle));
    fireEvent.click(screen.getByRole('button', { name: 'Activar CC por mí' }));
    expect(props.onEnableCc).toHaveBeenCalledOnce();
  });

  it('leyendo: muestra la frase que suena', () => {
    setup({
      tab: {
        videoId: VIDEO,
        title: 'Mi vídeo',
        subtitles: SUBTITLES.ready,
        playback: PLAYBACK.reading,
      },
    });
    expect(screen.getByTestId('current-phrase').textContent).toBe('«Hello there»');
    expect(screen.getByText('Mi vídeo')).toBeTruthy();
  });

  it('apagado: pastilla "Apagado" y texto del interruptor', () => {
    setup({ settings: settings({ enabled: false }) });
    expect(pill().textContent).toBe('Apagado');
    const toggle = screen.getByRole('switch', { name: 'Leer en voz alta' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText('Apagado · el vídeo suena como siempre')).toBeTruthy();
  });
});

describe('PopupView: controles', () => {
  it('el interruptor tiene nombre accesible y cambia enabled', () => {
    const props = setup();
    const toggle = screen.getByRole('switch', { name: 'Leer en voz alta' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    expect(props.onUpdate).toHaveBeenCalledWith({ enabled: false });
  });

  it('velocidad 0,5–3× con marcas; al arrastrar guarda con espera y al soltar al momento', () => {
    const props = setup({ settings: settings({ speed: 1.2 }) });
    const speed = screen.getByRole('slider', { name: 'Velocidad' }) as HTMLInputElement;
    expect([speed.min, speed.max, speed.step]).toEqual(['0.5', '3', '0.1']);
    expect(speed.getAttribute('aria-valuetext')).toBe('1,2×');
    expect(document.querySelector('.vr-ticks')?.textContent).toBe('0,5×1×1,5×2×2,5×3×');
    fireEvent.input(speed, { target: { value: '1.5' } });
    expect(props.onUpdate).toHaveBeenLastCalledWith({ speed: 1.5 }, { debounceMs: 200 });
    fireEvent.change(speed, { target: { value: '1.6' } });
    expect(props.onUpdate).toHaveBeenLastCalledWith({ speed: 1.6 });
  });

  it('con traducción, la voz es la del idioma de la persona', () => {
    const props = setup({ settings: settings({ translate: { enabled: true, target: 'fr' } }) });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar voz' }));
    expect(props.onOpenVoicePicker).toHaveBeenCalledWith('fr');
  });

  it('voz: muestra la elegida con favorita y "Oír" la reproduce', () => {
    // Sin traducción se lee en el idioma de la pista (inglés).
    const props = setup({
      settings: settings({
        voiceByLang: { en: 'v-dan' },
        favoriteVoiceByLang: { en: 'v-dan' },
        translate: { enabled: false, target: 'es' },
      }),
    });
    const card = screen.getByTestId('voice-card');
    expect(card.textContent).toContain('Daniel');
    expect(card.textContent).toContain('Favorita');
    fireEvent.click(screen.getByRole('button', { name: 'Oír una muestra de Daniel' }));
    expect(props.onSample).toHaveBeenCalledWith(expect.objectContaining({ id: 'v-dan' }), 'en');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar voz' }));
    expect(props.onOpenVoicePicker).toHaveBeenCalledWith('en');
  });

  it('sin voces para el idioma: lo dice', () => {
    setup({ voices: [], settings: settings({ translate: { enabled: false, target: 'es' } }) });
    expect(screen.getByTestId('voice-none').textContent).toContain(
      'No hay voces instaladas para inglés',
    );
  });

  it('idioma de la pista con chip de tipo; cambiar pista', () => {
    const props = setup();
    expect(screen.getByTestId('track-kind').textContent).toBe('Automáticos');
    fireEvent.change(screen.getByRole('combobox', { name: 'Subtítulos del vídeo' }), {
      target: { value: '.es' },
    });
    expect(props.onSelectTrack).toHaveBeenCalledWith('.es');
  });

  it('"Más opciones" despliega tono, volumen y desfase', () => {
    setup();
    const more = screen.getByRole('button', { name: 'Más opciones (tono, volumen, desfase)' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('slider', { name: 'Tono' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Volumen de la voz' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Adelantar o atrasar la voz' })).toBeTruthy();
  });

  it('accesos rápidos', () => {
    const props = setup();
    const nav = screen.getByRole('navigation', { name: 'Accesos rápidos' });
    // Transcripción y ajustes son botones de icono: su nombre va en aria-label.
    expect(
      [...nav.querySelectorAll('a')].map((a) => a.getAttribute('aria-label') ?? a.textContent),
    ).toEqual(['Sincronización', 'Atajos', 'Transcripción', 'Ajustes']);
    fireEvent.click(screen.getByRole('link', { name: 'Sincronización' }));
    expect(props.onOpenLink).toHaveBeenCalledWith('sync');
    fireEvent.click(screen.getByRole('link', { name: 'Transcripción' }));
    expect(props.onOpenLink).toHaveBeenCalledWith('transcript');
  });

  it('todos los botones, barras y selectores tienen nombre accesible', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /Más opciones/ }));
    const controls = document.querySelectorAll('button, input, select, a');
    for (const el of controls) {
      const name =
        el.getAttribute('aria-label') ??
        (el.getAttribute('aria-labelledby')
          ? document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent
          : null) ??
        (el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : null) ??
        el.textContent;
      expect(name?.trim(), el.outerHTML).toBeTruthy();
    }
  });
});
