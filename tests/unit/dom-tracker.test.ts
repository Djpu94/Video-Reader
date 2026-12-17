import { describe, expect, it } from 'vitest';
import { DomCaptionTracker, readCaptionLines } from '@/lib/subtitles/providers/dom';

describe('DomCaptionTracker', () => {
  it('una línea que crece es la misma; al desaparecer se cierra como cue', () => {
    const t = new DomCaptionTracker('en', 'auto');
    expect(t.update(['hello'], 1000)).toEqual([]);
    expect(t.update(['hello there'], 1400)).toEqual([]);
    expect(t.update(['hello there', 'how are'], 2000)).toEqual([]);
    const closed = t.update(['how are you'], 3000);
    expect(closed).toEqual([
      { id: 'd0', startMs: 1000, endMs: 3000, text: 'hello there', lang: 'en', source: 'auto' },
    ]);
    expect(t.flush(4000)).toEqual([
      { id: 'd1', startMs: 2000, endMs: 4000, text: 'how are you', lang: 'en', source: 'auto' },
    ]);
  });

  it('subtítulos manuales: cada reemplazo cierra el anterior', () => {
    const t = new DomCaptionTracker('es', 'manual');
    t.update(['Hola'], 0);
    expect(t.update(['¿Qué tal?'], 1500).map((c) => [c.text, c.startMs, c.endMs])).toEqual([
      ['Hola', 0, 1500],
    ]);
    expect(t.update([], 2500).map((c) => c.text)).toEqual(['¿Qué tal?']);
  });

  it('lee las líneas visuales del reproductor', () => {
    document.body.innerHTML = `
      <div class="ytp-caption-window-container">
        <span class="caption-visual-line"><span class="ytp-caption-segment">hello</span><span class="ytp-caption-segment">there</span></span>
        <span class="caption-visual-line"><span class="ytp-caption-segment">how are you</span></span>
      </div>`;
    expect(readCaptionLines(document)).toEqual(['hello there', 'how are you']);
  });
});
