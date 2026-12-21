import {
  type Backend,
  type NeuralVoice,
  type SynthesisPriority,
  SynthesisQueue,
  type SynthesizedAudio,
} from './engine';

/*
 * Kokoro-82M (prompt 11): voz natural para el doblaje. Licencia Apache 2.0; el modelo ONNX
 * (cuantizado a 8 bits, 92 MB) se comparte entre todas sus voces y cada voz es un vector de
 * estilo de 0,5 MB. Texto → fonemas IPA con el mismo eSpeak NG que Piper → ids de Kokoro →
 * modelo → muestras a 24 kHz.
 *
 * Solo idiomas cuyos fonemas salen de eSpeak (inglés, español, francés, hindi, italiano y
 * portugués de Brasil): el japonés y el chino de Kokoro necesitan otro fonemizador.
 */

export const KOKORO_SAMPLE_RATE = 24_000;
/** Dimensión del vector de estilo y filas del archivo de voz (una por longitud de la frase). */
const STYLE_DIM = 256;
const STYLE_ROWS = 510;
/** Contexto del modelo: 512 ids, dos de ellos el relleno de los extremos. */
const MAX_TOKENS = 510;
const MIN_RATE = 0.5;
const MAX_RATE = 2;

/** Sesión ONNX del modelo Kokoro (compartida por todas sus voces). */
export interface KokoroSession {
  readonly backend: Backend;
  run(tokenIds: readonly number[], style: Float32Array, speed: number): Promise<Float32Array>;
  release(): Promise<void>;
}

/** Lo que Kokoro necesita del entorno: los ids de fonemas de eSpeak (los mismos de Piper). */
export interface KokoroPhonemizer {
  phonemeIds(text: string, espeakVoice: string): Promise<number[]>;
}

/*
 * Tablas generadas desde los datos oficiales: el mapa por defecto de piper-phonemize (id → símbolo,
 * en orden) y el vocabulario de Kokoro v1.0 (tokenizer.json, símbolo → id).
 */
const PIPER_SYMBOLS =
  '_^$ !\'(),-.:;?abcdefhijklmnopqrstuvwxyz\u00e6\u00e7\u00f0\u00f8\u0127\u014b\u0153\u01c0\u01c1\u01c2\u01c3\u0250\u0251\u0252\u0253\u0254\u0255\u0256\u0257\u0258\u0259\u025a\u025b\u025c\u025e\u025f\u0260\u0261\u0262\u0263\u0264\u0265\u0266\u0267\u0268\u026a\u026b\u026c\u026d\u026e\u026f\u0270\u0271\u0272\u0273\u0274\u0275\u0276\u0278\u0279\u027a\u027b\u027d\u027e\u0280\u0281\u0282\u0283\u0284\u0288\u0289\u028a\u028b\u028c\u028d\u028e\u028f\u0290\u0291\u0292\u0294\u0295\u0298\u0299\u029b\u029c\u029d\u029f\u02a1\u02a2\u02b2\u02c8\u02cc\u02d0\u02d1\u02de\u03b2\u03b8\u03c7\u1d7b\u2c710123456789\u0327\u0303\u032a\u032f\u0329\u02b0\u02e4\u03b5\u2193#"\u2191\u033a\u033bg\u02a6X\u031d\u030a\u025d\u02b7';

const KOKORO_SYMBOLS =
  '$;:,.!?\u2014\u2026"()\u201c\u201d \u0303\u02a3\u02a5\u02a6\u02a8\u1d5d\uab67AIOQSTWY\u1d4aabcdefhijklmnopqrstuvwxyz\u0251\u0250\u0252\u00e6\u03b2\u0254\u0255\u00e7\u0256\u00f0\u02a4\u0259\u025a\u025b\u025c\u025f\u0261\u0265\u0268\u026a\u029d\u026f\u0270\u014b\u0273\u0272\u0274\u00f8\u0278\u03b8\u0153\u0279\u027e\u027b\u0281\u027d\u0282\u0283\u0288\u02a7\u028a\u028b\u028c\u0263\u0264\u03c7\u028e\u0292\u0294\u02c8\u02cc\u02d0\u02b0\u02b2\u2193\u2192\u2197\u2198\u1d7b';
const KOKORO_IDS = [
  0, 1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 31, 33,
  35, 36, 39, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62,
  63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 75, 76, 77, 78, 80, 81, 82, 83, 85, 86, 87, 90, 92, 99,
  101, 102, 103, 110, 111, 112, 113, 114, 115, 116, 118, 119, 120, 123, 125, 126, 128, 129, 130,
  131, 132, 133, 135, 136, 138, 139, 140, 142, 143, 147, 148, 156, 157, 158, 162, 164, 169, 171,
  172, 173, 177,
];

const PIPER_PAD = 0;
const PIPER_BOS = 1;
const PIPER_EOS = 2;

const KOKORO_VOCAB: ReadonlyMap<string, number> = new Map(
  Array.from(KOKORO_SYMBOLS, (symbol, i) => [symbol, KOKORO_IDS[i] ?? 0]),
);
const PIPER_TABLE = Array.from(PIPER_SYMBOLS);

/** Ids de Piper (frases entre ^ y $, con relleno _ entre fonemas) → una cadena IPA por frase. */
export function piperIdsToSentences(ids: readonly number[]): string[] {
  const sentences: string[] = [];
  let current = '';
  for (const id of ids) {
    if (id === PIPER_PAD) continue;
    if (id === PIPER_BOS || id === PIPER_EOS) {
      if (current.trim()) sentences.push(current.trim());
      current = '';
      continue;
    }
    current += PIPER_TABLE[id] ?? '';
  }
  if (current.trim()) sentences.push(current.trim());
  return sentences;
}

/** Como misaki (la G2P de Kokoro): eSpeak escribe en dos símbolos lo que Kokoro aprendió en uno. */
const MERGED_SYMBOLS: readonly (readonly [string, string])[] = [
  ['tʃ', 'ʧ'],
  ['dʒ', 'ʤ'],
  ['ts', 'ʦ'],
  ['dz', 'ʣ'],
  ['aɪ', 'I'],
  ['aʊ', 'W'],
  ['eɪ', 'A'],
  ['oʊ', 'O'],
  ['əʊ', 'Q'],
  ['ɔɪ', 'Y'],
];

/** Fonemas de eSpeak → símbolos del vocabulario de Kokoro (lo desconocido se descarta). */
export function toKokoroPhonemes(ipa: string, lang: string): string {
  let phonemes = ipa.replaceAll('g', 'ɡ');
  if (lang.toLowerCase().startsWith('en')) {
    // Ajustes de kokoro-js para el inglés de eSpeak.
    phonemes = phonemes
      .replaceAll('ʲ', 'j')
      .replaceAll('r', 'ɹ')
      .replaceAll('x', 'k')
      .replaceAll('ɬ', 'l');
  }
  for (const [from, to] of MERGED_SYMBOLS) phonemes = phonemes.replaceAll(from, to);
  return Array.from(phonemes)
    .filter((symbol) => KOKORO_VOCAB.has(symbol))
    .join('');
}

/** Fonemas → ids, en trozos que caben en el contexto del modelo (cortando por espacios). */
export function kokoroTokenChunks(phonemes: string): number[][] {
  const chunks: number[][] = [];
  let chunk: number[] = [];
  let lastSpace = -1;
  for (const symbol of phonemes) {
    const id = KOKORO_VOCAB.get(symbol);
    if (id === undefined) continue;
    if (chunk.length === MAX_TOKENS) {
      const cut = lastSpace > 0 ? lastSpace : chunk.length;
      chunks.push(chunk.slice(0, cut));
      chunk = chunk.slice(cut + (lastSpace > 0 ? 1 : 0));
      lastSpace = -1;
    }
    if (symbol === ' ') lastSpace = chunk.length;
    chunk.push(id);
  }
  if (chunk.length) chunks.push(chunk);
  return chunks.filter((c) => c.length > 0);
}

/** Vector de estilo para una frase de `tokenCount` ids (el archivo trae uno por longitud). */
export function styleFor(styles: Float32Array, tokenCount: number): Float32Array {
  const row = Math.min(Math.max(tokenCount, 0), STYLE_ROWS - 1);
  return styles.slice(row * STYLE_DIM, (row + 1) * STYLE_DIM);
}

export function parseKokoroStyles(bytes: ArrayBuffer): Float32Array {
  if (bytes.byteLength !== STYLE_ROWS * STYLE_DIM * 4) {
    throw new Error('El archivo de la voz Kokoro no tiene el tamaño esperado');
  }
  return new Float32Array(bytes.slice(0));
}

export interface KokoroVoiceOptions {
  /** BCP 47 de la voz (ajustes del inglés). */
  lang: string;
  /** Voz de eSpeak NG para los fonemas. */
  espeak: string;
}

/** Una voz Kokoro: el modelo compartido más su vector de estilo. */
export class KokoroVoice implements NeuralVoice {
  readonly #options: KokoroVoiceOptions;
  readonly #styles: Float32Array;
  readonly #phonemizer: KokoroPhonemizer;
  readonly #session: KokoroSession;
  readonly #queue = new SynthesisQueue();

  constructor(
    options: KokoroVoiceOptions,
    styles: ArrayBuffer,
    phonemizer: KokoroPhonemizer,
    session: KokoroSession,
  ) {
    this.#options = options;
    this.#styles = parseKokoroStyles(styles);
    this.#phonemizer = phonemizer;
    this.#session = session;
  }

  get backend(): Backend {
    return this.#session.backend;
  }

  synthesize(
    text: string,
    rate: number,
    priority: SynthesisPriority = 'ahead',
  ): Promise<SynthesizedAudio> {
    return this.#queue.add(() => this.#synthesizeNow(text, rate), priority);
  }

  /** El modelo es compartido: lo suelta el servicio, no cada voz. */
  async release(): Promise<void> {}

  async #synthesizeNow(text: string, rate: number): Promise<SynthesizedAudio> {
    const ids = await this.#phonemizer.phonemeIds(text, this.#options.espeak);
    const phonemes = piperIdsToSentences(ids)
      .map((sentence) => toKokoroPhonemes(sentence, this.#options.lang))
      .join(' ');
    const speed = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
    const parts: Float32Array[] = [];
    for (const tokens of kokoroTokenChunks(phonemes)) {
      const style = styleFor(this.#styles, tokens.length);
      parts.push(await this.#session.run([0, ...tokens, 0], style, speed));
    }
    return { samples: concatSamples(parts), sampleRate: KOKORO_SAMPLE_RATE };
  }
}

function concatSamples(parts: readonly Float32Array[]): Float32Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
