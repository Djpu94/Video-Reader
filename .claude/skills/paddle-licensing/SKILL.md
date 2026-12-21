---

name: paddle-licensing
description: Plan Premium de Lee YouTube con Paddle como merchant of record: checkout, activación de licencia, periodo de gracia sin conexión, prueba gratuita y límites del plan Free. Úsala al diseñar o implementar compra, licencias, límites de uso o copy de precios. Keywords: Paddle, license, checkout, webhook, Premium, trial, grace period, paywall, dark patterns.
---

# Paddle + licencias

> **Estado: planificado.** No hay código de licencias todavía. Esta skill fija las reglas para
> cuando se implemente; verifica nombres antes de citarlos.

## Diseño propuesto

```text
popup/opciones ── LicenseRepository (src/lib/license/license.ts) ── storage.local (estado mínimo)
                                │
                                └─ servidor propio (opcional) ── Paddle API / webhooks (firma verificada)
checkout: pestaña nueva con el checkout alojado de Paddle (nunca dentro de la extensión)
```

- `LicenseRepository`: `isPremium()`, `activate(key)`, `refresh()`, `getGraceUntil()`, `watch(cb)`.
- La UI y el scheduler **nunca** hablan con Paddle ni leen storage directamente.
- Las capacidades Premium se consultan por nombre (`can('neural-voice')`), no por plan.

## Reglas

### Pago

- Paddle es **merchant of record**: impuestos, tarjetas, facturas y reembolsos son suyos.
- Solo **checkout alojado** de Paddle, abierto en una pestaña (`browser.tabs.create`). Ningún
  formulario de pago propio, nunca datos de tarjeta en la extensión.

### Licencia

- Verificación al activar y luego cada 7 días (con `browser.alarms`, no `setInterval`).
- **Gracia sin conexión** (p. ej. 14 días desde la última verificación correcta): "Sin conexión,
  seguimos con tu licencia". Nunca bloquear al usuario que pagó por un fallo de red.
- Guardar solo: id de instalación, estado de licencia, fecha de última verificación, fin de gracia.
  Nada de datos personales ni de tarjeta. En `storage.local`, **no** en `sync`.
- Webhooks (si hay servidor): verifica la firma de Paddle; jamás confíes en un payload sin firmar.
  La extensión nunca recibe webhooks directamente.

### Plan Free y prueba

- Contador de uso **local** (p. ej. minutos leídos al mes).
- Validación opcional por servidor: envía solo id de instalación + minutos. **Nunca** títulos,
  ids de vídeo, subtítulos ni texto traducido.
- Prueba de 7 días sin tarjeta. Al expirar, vuelve a Free **sin perder ajustes ni cachés**.

### Copy y ética

- Sin _dark patterns_: nada de urgencia falsa, contadores inventados, opciones preseleccionadas ni
  "¿seguro que quieres perder…?". Cancelación en un clic, explicada.
- Copy neutro y concreto: qué incluye, precio con impuestos, cómo cancelar.
- El límite Free se comunica antes de alcanzarlo y nunca corta una frase a la mitad.

### Tests

- `LicenseRepository` con reloj inyectado y un cliente HTTP doble: activación, renovación,
  gracia, expiración de prueba, sin conexión.
- E2E: el botón de compra abre una pestaña con la URL esperada (sin pagar).

## Anti-patrones

- Comprobar la licencia en cada frase leída.
- Ofuscar el código para "proteger" la licencia (es una extensión: el código es visible; la
  protección real está en el servidor).
- Mezclar lógica de licencia en componentes.

## Legibilidad

`isPremium()` y `can('feature')` se leen solos. Si una pantalla necesita saber de Paddle, de
fechas de gracia o de webhooks, la abstracción está filtrando.
