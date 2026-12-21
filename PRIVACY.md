# Política de privacidad · Privacy policy

**Vozía** (antes «Lee YouTube») · versión 1.0.0 · última actualización: 20 de diciembre de 2026

[Español](#español) · [English](#english)

---

## Español

### En resumen

Cero telemetría. Vozía no recoge, no envía y no vende ningún dato tuyo. No tiene servidor
propio, ni cuentas, ni analítica, ni publicidad.

### Qué datos maneja y dónde se quedan

| Dato                                                                  | Para qué                                               | Dónde se guarda                                                                                                                                                              |
| --------------------------------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Subtítulos del vídeo que ves                                          | Leerlos en voz alta y mostrar la transcripción         | Solo en la memoria de la pestaña; se olvidan al cerrarla                                                                                                                     |
| Traducciones de esos subtítulos                                       | No traducir dos veces el mismo vídeo                   | IndexedDB de la extensión, en tu equipo                                                                                                                                      |
| Tus ajustes (voz, velocidad, reglas, diccionario, perfiles por canal) | Recordar cómo quieres la lectura                       | `chrome.storage`: lo básico se sincroniza con tu cuenta de Chrome si tienes la sincronización activada (lo hace Google, no nosotros); las listas largas, solo en este equipo |
| Modelos de traducción y voces naturales que descargas                 | Traducir y hablar sin conexión                         | Almacenamiento de la extensión (IndexedDB y OPFS), en tu equipo                                                                                                              |
| Archivos SRT/VTT que cargas o exportas                                | Usar tus propios subtítulos o guardar la transcripción | Se leen en tu equipo; nunca se suben a ningún sitio                                                                                                                          |

Todo el procesamiento (subtítulos, traducción y síntesis de voz) ocurre en tu equipo.

### Conexiones a internet

La extensión solo se conecta a:

- **youtube.com** (la página que ya estás viendo) para leer los subtítulos del vídeo, e
  **i.ytimg.com** para la miniatura del vídeo en el popup.
- **bergamot.s3.amazonaws.com**, **huggingface.co** y **cdn.jsdelivr.net**, solo cuando eliges
  descargar un paquete de traducción o una voz natural (Piper o Kokoro). Son descargas de archivos
  públicos: no llevan ningún dato tuyo ni identificadores.

Si usas el Traductor integrado de Chrome, lo gestiona Chrome en tu equipo. Si no hay traducción
local a tu idioma, se usa la traducción automática de subtítulos de YouTube: la pide el propio
reproductor de YouTube, igual que cuando eliges «Traducir automáticamente» en él. Con la lectura
apagada no se buscan subtítulos.

### Permisos

- `storage`: guardar tus ajustes.
- `offscreen`: reproducir la voz natural y traducir sin bloquear la página.
- `sidePanel`: mostrar la transcripción en el panel lateral.
- Acceso a `youtube.com`: leer los subtítulos y añadir el botón al reproductor.
- Acceso a `bergamot.s3.amazonaws.com`: descargar los paquetes de traducción.

### Tus controles

- Opciones → **Copia y restablecer**: exporta tus ajustes en JSON, impórtalos o vuelve a los
  valores de fábrica.
- Opciones → **Voz y lectura**: borra las voces descargadas.
- Desinstalar la extensión borra todos sus datos de tu equipo.

### Menores

La extensión no recoge datos de nadie, tampoco de menores.

### Cambios

Si esta política cambia, se publicará aquí con la fecha nueva y una nota en las novedades de la
versión.

### Contacto

Abre una incidencia en el repositorio del proyecto: <https://github.com/Djpu94/Video-Reader/issues>.

---

## English

### Summary

Zero telemetry. Vozía does not collect, send or sell any of your data. It has no server of
its own, no accounts, no analytics and no ads.

### What data it handles and where it stays

| Data                                                              | Purpose                                       | Where it is stored                                                                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Subtitles of the video you watch                                  | Read them aloud and show the transcript       | Only in the tab’s memory; forgotten when you close it                                                                                            |
| Translations of those subtitles                                   | Avoid translating the same video twice        | The extension’s IndexedDB, on your device                                                                                                        |
| Your settings (voice, speed, rules, dictionary, channel profiles) | Remember how you want the reading             | `chrome.storage`: the basics sync with your Chrome account if Chrome sync is on (done by Google, not by us); long lists stay on this device only |
| Translation models and natural voices you download                | Translate and speak offline                   | Extension storage (IndexedDB and OPFS), on your device                                                                                           |
| SRT/VTT files you load or export                                  | Use your own subtitles or save the transcript | Read on your device; never uploaded anywhere                                                                                                     |

All processing (subtitles, translation and speech synthesis) happens on your device.

### Internet connections

The extension only connects to:

- **youtube.com** (the page you are already watching) to read the video’s subtitles, and
  **i.ytimg.com** for the video thumbnail in the popup.
- **bergamot.s3.amazonaws.com**, **huggingface.co** and **cdn.jsdelivr.net**, only when you
  choose to download a translation package or a natural voice (Piper or Kokoro). These are
  downloads of public files: they carry none of your data and no identifiers.

If you use Chrome’s built-in Translator, Chrome handles it on your device. If there is no local
translation into your language, YouTube’s automatic subtitle translation is used: the YouTube
player itself requests it, just as when you choose “Auto-translate” in it. With reading off, no
subtitles are fetched.

### Permissions

- `storage`: save your settings.
- `offscreen`: play the natural voice and translate without slowing the page.
- `sidePanel`: show the transcript in the side panel.
- Access to `youtube.com`: read the subtitles and add the button to the player.
- Access to `bergamot.s3.amazonaws.com`: download translation packages.

### Your controls

- Options → **Backup and reset**: export your settings as JSON, import them or go back to the
  defaults.
- Options → **Voice and reading**: delete downloaded voices.
- Uninstalling the extension deletes all its data from your device.

### Children

The extension collects no data from anyone, including children.

### Changes

If this policy changes, it will be published here with the new date and a note in the release
notes.

### Contact

Open an issue in the project repository: <https://github.com/Djpu94/Video-Reader/issues>.
