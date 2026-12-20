import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFrameScheduler } from '@/lib/playback/media';
import { mapWordToSource } from '@/lib/speech/words';
import { playerResponseChannel } from '@/lib/subtitles/tracks';
import { lowerVideoQuality, watchUserCaptions } from '@/lib/youtube/player';

const wordOf = (text: string, word: string) => ({
  charIndex: text.indexOf(word),
  charLength: word.length,
});
const textAt = (text: string, w: { charIndex: number; charLength: number } | undefined) =>
  w ? text.slice(w.charIndex, w.charIndex + w.charLength) : undefined;

describe('resaltado con texto transformado', () => {
  it('sin cambios, la palabra es la misma', () => {
    const w = wordOf('hola mundo', 'mundo');
    expect(mapWordToSource('hola mundo', 'hola mundo', w)).toBe(w);
  });

  it('con etiquetas quitadas, se resalta la misma palabra en la frase', () => {
    const source = '[Música] Hola de nuevo';
    const spoken = 'Hola de nuevo';
    expect(textAt(source, mapWordToSource(spoken, source, wordOf(spoken, 'nuevo')))).toBe('nuevo');
  });

  it('una palabra cambiada por el diccionario se resalta en su sitio', () => {
    const source = 'Uso la API hoy';
    const spoken = 'Uso la a pe i hoy';
    const mapped = mapWordToSource(spoken, source, wordOf(spoken, 'pe'));
    expect(textAt(source, mapped)).toBe('API');
    expect(textAt(source, mapWordToSource(spoken, source, wordOf(spoken, 'hoy')))).toBe('hoy');
  });

  it('palabras repetidas: la más cercana a su posición', () => {
    const source = 'sí, sí y no, sí';
    const spoken = 'sí, sí y no, sí';
    const last = { charIndex: source.lastIndexOf('sí'), charLength: 2 };
    expect(mapWordToSource(`${spoken} `, source, last)?.charIndex).toBe(last.charIndex);
  });
});

describe('canal del vídeo', () => {
  it('lee el canal de videoDetails', () => {
    const pr = { videoDetails: { videoId: 'x', channelId: 'UC1', author: ' Cocina ' } };
    expect(playerResponseChannel(pr)).toEqual({ channelId: 'UC1', channelName: 'Cocina' });
  });

  it('sin canal (o respuesta rara), nada', () => {
    expect(playerResponseChannel({ videoDetails: { videoId: 'x' } })).toBeUndefined();
    expect(playerResponseChannel('nada')).toBeUndefined();
    expect(playerResponseChannel({ videoDetails: { channelId: 'UC2' } })).toEqual({
      channelId: 'UC2',
      channelName: 'UC2',
    });
  });
});

describe('modo solo audio', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('con la pestaña oculta usa temporizadores; si no, fotogramas', () => {
    vi.useFakeTimers();
    const doc = { hidden: true };
    let audioOnly = true;
    const frames = createFrameScheduler(doc, () => audioOnly, 100);
    const cb = vi.fn();

    frames.requestFrame(cb);
    vi.advanceTimersByTime(100);
    expect(cb).toHaveBeenCalledTimes(1);

    const id = frames.requestFrame(cb);
    frames.cancelFrame(id);
    vi.advanceTimersByTime(200);
    expect(cb).toHaveBeenCalledTimes(1);

    audioOnly = false;
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame');
    frames.requestFrame(cb);
    expect(raf).toHaveBeenCalled();
  });

  it('baja la calidad al mínimo y la deja como estaba', () => {
    const setRange = vi.fn();
    const player = Object.assign(document.createElement('div'), {
      id: 'movie_player',
      getPlaybackQuality: () => 'hd720',
      getAvailableQualityLevels: () => ['hd720', 'large', 'tiny', 'auto'],
      setPlaybackQualityRange: setRange,
    });
    document.body.append(player);

    const restore = lowerVideoQuality(document);
    expect(setRange).toHaveBeenLastCalledWith('tiny', 'tiny');
    restore();
    expect(setRange).toHaveBeenLastCalledWith('hd720', 'hd720');
  });
});

describe('leer solo con CC', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.getElementById('lee-youtube-hide-captions')?.remove();
  });

  const setup = () => {
    document.body.innerHTML =
      '<div id="movie_player"><button class="ytp-subtitles-button" aria-pressed="false"></button></div>';
    const button = document.querySelector('button') as HTMLButtonElement;
    const onChange = vi.fn();
    const watcher = watchUserCaptions(document, onChange);
    return { button, onChange, watcher };
  };

  it('avisa cuando la persona enciende o apaga CC', async () => {
    const { button, onChange, watcher } = setup();
    button.setAttribute('aria-pressed', 'true');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(true));
    expect(watcher.on).toBe(true);
    watcher.stop();
  });

  it('no cuenta mientras la extensión captura con los subtítulos ocultos', async () => {
    const { button, onChange, watcher } = setup();
    const style = document.createElement('style');
    style.id = 'lee-youtube-hide-captions';
    document.head.append(style);
    button.setAttribute('aria-pressed', 'true');
    await new Promise((r) => setTimeout(r, 0));
    expect(onChange).not.toHaveBeenCalled();
    expect(watcher.on).toBe(false);
    watcher.stop();
  });
});
