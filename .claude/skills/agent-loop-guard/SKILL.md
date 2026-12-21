---

name: agent-loop-guard
description: Evita bucles agénticos y gasto innecesario de tokens en sesiones de código en Lee YouTube. Úsala al empezar una tarea larga, cuando un comando o test falla por segunda vez, cuando la exploración se alarga sin entregable o antes de releer archivos grandes o pegar logs. Keywords: agent loop, retry limit, token budget, context window, stop condition, checkpoint, exploration, logs, cache.
---

# Evitar el bucle y ahorrar tokens

## 1. Antes de empezar: condición de parada

Escribe en una línea (para ti, no hace falta mostrarla):

- **Hecho** = qué comando verde o qué comportamiento lo demuestra
  (`pnpm lint && pnpm test` verdes + test nuevo X).
- **Presupuesto** = máximo de intentos por obstáculo (3) y de pasos de exploración antes de entregar algo.

## 2. Reglas

### Explorar con precisión

- **Busca antes de abrir**: `Grep`/`Glob` por símbolo o nombre; luego lee **rangos** (offset/limit),
  no archivos completos. `scheduler.ts`, `orchestrator.ts` y `es.ts` son largos: lee solo la función.
- Usa el mapa del proyecto (`.claude/skills/README.md`, README del repo) antes de recorrer carpetas.
- No releas un archivo justo después de editarlo: la herramienta ya confirmó el cambio.
- No vuelvas a derivar hechos ya establecidos en la conversación.

### Ejecutar con mesura

- Durante el trabajo, corre **el test objetivo**:
  `npx pnpm@10 vitest run tests/unit/<x>.test.ts -t "<nombre>"`.
  La suite completa y `lint` una vez al final (y antes de commitear).
- E2E solo si se tocaron entrypoints, manifest o un journey; siempre tras `build`.
- Salidas grandes: filtra (`| tail -40`, `grep -n "FAIL\|Error"`). **Nunca** pegues logs enteros.

### Límite de reintentos

- Máximo **3 intentos** para el mismo error. Cada intento debe cambiar **una hipótesis**, no repetir
  el comando esperando otro resultado.
- Al tercero: para y reporta qué probaste, el error actual (2–5 líneas) y la siguiente hipótesis.
- Señales de bucle: mismo error dos veces seguidas; editar y revertir lo mismo; aumentar timeouts
  para que "pase"; leer el mismo archivo por tercera vez.

### Particularidades de este entorno (Windows)

- pnpm siempre como `npx pnpm@10 …`.
- No canalices heredocs a `python -` (se cuelga con el stub de la Store): escribe scripts Node al
  directorio scratch y ejecútalos.
- Parches con scripts: anclas cortas y únicas; si Biome reformateó, relee **solo** la región.
- `grep` en bash rechaza patrones que empiezan por `->`: usa `-e`.

### Checkpoints

Tras cada paso verde, una línea mental: qué cambió · qué sigue · qué está bloqueado. Si la sesión
se compacta, ese estado es lo que debe sobrevivir.

### Escalar en lugar de girar

- Bloqueado por una decisión que es del usuario (alcance, producto, credenciales) → **una pregunta
  concreta** con la opción recomendada, no otro intento.
- Bloqueado por el entorno (falta Chrome con Translator API, sin red) → documenta la prueba manual
  y sigue con lo verificable.

### Contexto y caché

- Mantén estable lo estable (contratos, skills): no reescribas archivos enteros para cambiar 3 líneas;
  usa ediciones puntuales.
- Herramientas independientes en paralelo; dependientes en serie.
- No lances subagentes para lo que una búsqueda directa resuelve.

## 3. Protocolo de parada

```text
si intentos(error) >= 3 y no hay avance:
    parar
    informar: qué se intentó (lista corta) · error actual (2–5 líneas) · siguiente hipótesis · qué se necesita
```

## 4. Cierre

- Resumen del diff (archivos y propósito) y los **comandos exactos** que se ejecutaron con su resultado.
- Lo no verificado, dicho explícitamente.
- Commit/push **solo** si el usuario lo pidió.

## Legibilidad

Un historial que se lee en 30 segundos es un historial que no desperdició tokens. Si el resumen
final no cabe en una pantalla, la sesión se desvió del objetivo.
