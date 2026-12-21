---

name: web-speech
description: Fiabilidad de la Web Speech API (speechSynthesis) para la voz del sistema en Lee YouTube. Úsala al implementar, depurar o testear reproducción de voz, selección de voces, velocidad/tono/volumen o cortes de audio. Keywords: speechSynthesis, SpeechSynthesisUtterance, voices, voiceschanged, cancel, pause, resume, localService, Chrome TTS bugs.
---

# Web Speech API

## Arquitectura vigente

```text
Scheduler (playback/scheduler.ts) ── SchedulerSpeech ──▶ SwitchableSpeech (speech/switchable.ts)
                                                         ├─ SystemSpeech (speech/system-speech.ts)  ← speechSynthesis
                                                         └─ FakeSpeech   (speech/fake-speech.ts)    ← tests y flag fakeSpeech
```

- `estimator.ts` estima duración (para la política de ajuste/fit y la voz simulada).
- `voices.ts` filtra y ordena voces; la UI las presenta con `src/lib/ui/voice/`.
- El scheduler **no sabe** que existe `speechSynthesis`: solo ve la interfaz.

## Reglas

### Voces

- Solo voces locales: `voice.localService === true` y sin las "Google …" (remotas, envían el texto
  a la red y rompen la promesa de privacidad).
- `getVoices()` viene vacío hasta el primer `voiceschanged`: espera el evento con timeout; una lista
  vacía **no** significa "no soportado".
- La voz elegida por el usuario gana a la favorita; si ya no existe, cae a la mejor del idioma y
  avisa en la UI (no en silencio).
- Identifica voces por `voiceURI` (estable), no por índice.

### Utterances

- Fija siempre `lang`, `voice`, `rate`, `pitch`, `volume`. No dependas de los valores por defecto.
- **Una utterance a la vez.** La cola vive en el scheduler, no en el navegador.
- Maneja `onend` **y** `onerror` (`interrupted`/`canceled` son esperables al cancelar): el
  scheduler nunca debe quedarse esperando una promesa sin resolver. Añade un timeout de seguridad
  proporcional a la duración estimada.
- Texto largo → frases (el segmentador ya corta en 20 palabras / 8 s); algunos motores truncan.

### Bugs conocidos de Chrome/Edge

- `speak()` justo tras `cancel()` puede perderse o cortarse: cancela solo si `speaking || pending`
  y deja un tick antes del siguiente `speak()`.
- `pause()`/`resume()` son poco fiables en algunas voces: el proyecto prefiere **cancelar y
  reanunciar** la frase actual al cambiar ajustes (reinicio del cue en curso).
- En pestañas en segundo plano Chrome puede pausar el TTS tras ~15 s en voces largas: frases cortas.

### Contexto

- **Nunca** desde el service worker (no hay `speechSynthesis`). Hoy en el content script isolated;
  la voz neuronal irá al offscreen (ver `piper-onnx`).
- `cancel()` es global para la página: el `SystemSpeech` es su único dueño.

### Cambios en caliente

- Cambio de velocidad/voz/tono debe oírse en < 1 s: el scheduler reinicia el cue actual con los
  nuevos ajustes (criterio de aceptación del prompt 4).

## Tests

- Lógica del scheduler con `FakeSpeech` + `FakeMedia` + timers falsos (`tests/unit/playback-fakes.ts`).
- `SystemSpeech` con un `speechSynthesis` doble que emite `voiceschanged`, `end` y `error`.
- E2E con el flag `fakeSpeech` (Playwright no tiene voces): se verifica la sincronía, no el audio.

## Anti-patrones

- Llamar a `speechSynthesis` desde componentes o desde el scheduler.
- Encolar varias utterances en el navegador para "ganar fluidez".
- Asumir que `onend` siempre llega.

## Legibilidad

Todo el ruido del navegador (eventos, bugs, timeouts) queda dentro de `SystemSpeech`. Quien lea
el scheduler debe ver "habla esta frase y espera", nada más.
