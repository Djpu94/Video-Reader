---
name: piper-onnx
description: Voz neuronal local con Piper (VITS) + onnxruntime-web (WASM) en el documento offscreen de Lee YouTube. Úsala al tocar src/lib/speech/neural/, cargar o cachear modelos de voz, medir latencia, gestionar memoria o integrar el trabajo 'tts' del offscreen. Keywords: Piper, ONNX, onnxruntime-web, WebGPU, WASM, VITS, phonemizer, piper_phonemize, offscreen, TTS, OPFS, prefetch.
---

# Piper + onnxruntime-web

> **Estado: implementado (prompt 6).** Código en `src/lib/speech/neural/`. Verifica nombres antes
> de citarlos.
>
> **Kokoro-82M (prompt 11):** `kokoro.ts` reutiliza el eSpeak de Piper (ids de Piper → IPA →
> vocabulario de Kokoro) y `KokoroVoice` implementa `NeuralVoice` con la misma `SynthesisQueue`.
> El modelo q8 (92 MB) se comparte entre voces; cada voz es un `.bin` de estilos 510×256. Va en
> WASM multihilo (COOP/COEP en el manifest, ORT servido desde `/ort/`); WebGPU no compensa.

## Encaje en la arquitectura

```text
content script: NeuralSpeech (SchedulerSpeech) ── runTtsJobOffscreen ──▶ SW relay ──▶ offscreen
  └─ envuelve SystemSpeechProvider (fallback)                          └─ createJobServer({ tts })
                                                                          └─ NeuralSpeechService
                                                                             ├─ VoiceStore (OPFS)
                                                                             ├─ PiperVoice (engine)
                                                                             └─ AudioOutput (<audio>)
```

| Archivo | Qué hace |
| --- | --- |
| `catalog.json` / `catalog.ts` | Voces incluidas (URL fijada a una revisión, tamaño, SHA-256) y datos de eSpeak compartidos. |
| `voice-store.ts` | Descarga con progreso y cancelación, verifica SHA-256 **antes** de escribir en OPFS (`voices/`), re-verifica al cargar. |
| `engine.ts` | `PiperVoice`: fonemas → tensor → audio; cola con prioridad `now` / `ahead`. Sin APIs del navegador. |
| `onnx-runtime.ts` | Runtime real: `piper_phonemize` (`/piper/`) + `onnxruntime-web/wasm`. |
| `audio-output.ts` | WAV PCM 16 bits en `<audio>` con `preservesPitch` y `playbackRate`. |
| `protocol.ts` | `TtsPayloadSchema` (`synthesize` / `speak`), `TtsChunkSchema` (`synthesized` / `started`), `TTS_ERRORS`. |
| `service.ts` | Offscreen: LRU de 24 clips, una voz cargada, mapea errores a `JobError`. |
| `neural-speech.ts` | Content script: `prefetch`, `measuredDurationMs`, `speak` con fallback, `onAudioStart`. |

## Reglas

### Ejecución
- **Siempre en el offscreen** (motivos `WORKERS` + `AUDIO_PLAYBACK`), nunca en el content script.
- **Solo WASM, un hilo** (`ort.env.wasm.numThreads = 1`: el offscreen no tiene aislamiento de
  origen cruzado). WebGPU se midió y se descartó: su `.wasm` (28,7 MB, asyncify) tarda ~5 s en
  cargar la voz más ~3 s de shaders en la primera frase; el de solo WASM (14,8 MB) ~2,7 s y RTF
  ≈ 0,12. Reabrir WebGPU solo con una medición que lo justifique (y voces más grandes).
- El `.wasm` de onnxruntime lo emite Vite (`new URL(..., import.meta.url)`); no lo copies a mano.
  `piper_phonemize.{js,wasm}` sí se copian a `/piper/` en `build:publicAssets` (código: debe ser
  local en MV3). Sus datos (18 MB) se descargan con la primera voz.
- No uses el paquete npm `phonemizer`: solo inglés.

### Sesiones y memoria
- **Una voz cargada**; al cambiar, `release()` de la anterior y vaciar la caché de clips.
- Nunca una sesión por frase. Libera los tensores de salida (`output.dispose()`).
- El runtime (fonemizador) se crea una vez y se reutiliza; fonemizar cuesta 13–50 ms.

### Modelos
- Nuevas voces: añádelas a `catalog.json` con SHA-256 y tamaño reales y URL con revisión fijada.
  Solo voces de un hablante (`num_speakers = 1`).
- **Nunca ejecutes bytes sin verificar**: `CorruptVoiceError` si el hash no coincide.
- Descarga solo tras gesto del usuario (popup/opciones), con `downloadBytes` de
  `src/lib/util/download.ts`.

### Latencia y sincronía
- Objetivo: primera frase < 1,5 s tras play con la voz en caché. Medido: 15 ms (en frío ~3,5 s).
- El planificador adelanta `PREFETCH_COUNT` frases en `PREFETCH_HORIZON_MS`, también en pausa:
  eso calienta el offscreen antes de que la persona pulse play. No lo quites.
- La duración real (`measuredDurationMs`) alimenta la política de ajuste. Cualquier envoltorio
  (`SwitchableSpeech`) debe **reenviar** `prefetch` y `measuredDurationMs`.
- Lo urgente nunca espera a re-sintetizar: la velocidad se ajusta con `playbackRate`.

### Fallos
- `voice-missing` / `voice-corrupt` / `voice-failed` ⇒ la voz se marca fallida, suena la del
  sistema y `onFallback` avisa **una vez**. Otros errores (puerto cortado) ⇒ solo esa frase.
- `retryFailedVoices()` al cambiar los ajustes de voz.

## Tests
- Dobles en `tests/unit/neural-fakes.ts` (`FakePiperRuntime`, `FakeAudioOutput`, `memoryFileStore`,
  `testCatalog`).
- Modelo corrupto de punta a punta por puertos: `tests/unit/neural-speech.test.ts`.
- Piper real (opcional, no CI): `PIPER_E2E_DIR=… pnpm test:e2e neural` — descarga, corta la red,
  reproduce y exige < 1,5 s sin fallback. Para ver la consola del offscreen en una E2E, lanza
  Chromium con `--enable-logging=stderr` y `DEBUG=pw:browser`.

## Legibilidad
El *plumbing* de ONNX vive en `onnx-runtime.ts`; `engine.ts` es puro y testeable; el planificador
solo ve `SchedulerSpeech`. No añadas archivos por capa: amplía los existentes.
