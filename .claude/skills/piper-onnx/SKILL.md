---

name: piper-onnx
description: Voz neuronal local con Piper (VITS) + onnxruntime-web (WebGPU/WASM) en el documento offscreen de Lee YouTube. Úsala al diseñar o implementar la voz neuronal, cargar o cachear modelos de voz, gestionar memoria/GPU o integrar el trabajo 'tts' del offscreen. Keywords: Piper, ONNX, onnxruntime-web, WebGPU, WASM, VITS, phonemizer, offscreen, TTS, AudioContext.
---

# Piper + onnxruntime-web

> **Estado: planificado (prompt 6).** Aún no hay código. Esta skill fija las reglas de diseño para
> que la implementación encaje con la infraestructura existente. Verifica nombres antes de citarlos.

## Encaje en la arquitectura

```text
content script ── runOffscreenJob({ kind: 'tts', id, payload }) ──▶ SW relay ──▶ offscreen
                                                                              └─ createJobServer({ tts: handler })
                                                                                 └─ PiperSpeechProvider (ONNX + audio)
```

- Reutiliza `src/lib/offscreen/{jobs,client,relay,server}.ts`: el handler `tts` es un _async
  generator_ que hace `yield` de chunks (`started`, `ended`, `error`), igual que `translate`.
- Define `TtsPayloadSchema` / `TtsChunkSchema` en un `src/lib/speech/piper/protocol.ts`
  (sustituye el `unknown` actual de `jobs.ts`).
- En el content script, un `OffscreenSpeech` implementa la misma interfaz que `SystemSpeech`, para
  que `SwitchableSpeech` cambie entre ellas sin que el scheduler lo note.
- Razón del offscreen: añadir `AUDIO_PLAYBACK` a la existente `WORKERS`.

## Reglas

### Ejecución

- **Siempre en el offscreen**, nunca en el content script (CSP de YouTube, memoria de la pestaña).
- Detecta `navigator.gpu` → WebGPU; si falla al crear sesión, WASM (`'wasm-unsafe-eval'` ya está
  en la CSP). Informa el backend en el estado para la UI ("Acelerado por GPU").
- Archivos de onnxruntime (`.wasm`, `.mjs`) copiados con el hook `build:publicAssets`, como Bergamot;
  configura `ort.env.wasm.wasmPaths` hacia `browser.runtime.getURL('/ort/')`.

### Sesiones y memoria

- **Una sesión por voz**, cacheada; al cambiar de voz, `session.release()` de la anterior.
- No crees sesión por utterance.
- Libera tensores/buffers GPU al terminar cada inferencia.
- Si la memoria crece: prueba `enableCpuMemArena: false` y mide con DevTools antes de cambiar más.
- Cierra el `AudioContext` cuando el offscreen queda sin trabajos (el SW lo cerrará igualmente).

### Modelos

- Catálogo `voices/catalog.json` con `{ id, lang, url, sizeBytes, sha256, sampleRate }`.
- Descarga bajo demanda **tras gesto del usuario** desde popup/opciones, con progreso (mismo patrón
  que `ModelStore` de Bergamot: streaming + SHA-256 + guardado).
- **Verifica el hash antes de cargar.** Nunca ejecutes bytes sin verificar.
- Pesos (50–100 MB) → OPFS; metadatos → Dexie (ver `dexie-opfs`).

### Latencia

- Objetivo: primera frase < 1,5 s con la voz en caché.
- Precalcula la **siguiente** frase mientras suena la actual (lookahead de 1, máximo 2).
- Cancela con `AbortSignal` (el puerto del trabajo se cierra ⇒ abortar inferencia y audio).
- Referencia: Piper VITS en WASM ≈ RTF 0,4–0,5 en Chromium de escritorio; WebGPU, menor.

### Fallos

- Cualquier error de carga/inferencia ⇒ **fallback a la voz del sistema** + aviso no bloqueante en la UI
  - log estructurado (`console.warn('[tts]', { voiceId, backend, error })`).

## Tests

- Handler `tts` con un `PiperEngine` doble (como `BergamotEngine` en los tests de traducción).
- `OffscreenSpeech` con `portPair()` de `tests/unit/translation-fakes.ts`.
- Test de fallback: el motor lanza ⇒ `SwitchableSpeech` pasa a `SystemSpeech`.
- Benchmark manual documentado en el README (no en CI).

## Legibilidad

El _plumbing_ de ONNX vive en `PiperSpeechProvider`; el scheduler solo ve la interfaz de voz.
Si el proveedor pasa de ~150 líneas, sepáralo en `model-store` (descarga/caché), `engine`
(inferencia) y `audio-queue` (reproducción) — tres archivos, no diez.
