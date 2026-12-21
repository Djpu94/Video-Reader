---

name: github-actions
description: CI con GitHub Actions para Lee YouTube (pnpm, lint, tipos, Vitest, build WXT, Playwright E2E). Úsala al editar .github/workflows, depurar fallos de CI, ajustar cachés o tiempos, o añadir pasos de release. Keywords: CI, GitHub Actions, workflow, pnpm, cache, Playwright browsers, artifacts, timeout, concurrency.
---

# GitHub Actions

## Workflow vigente (`.github/workflows/ci.yml`)

- Dispara en `push` a `main` y en todo `pull_request`; `concurrency` cancela ejecuciones viejas de la misma ref.
- Un job `ci` (`ubuntu-latest`, `timeout-minutes: 15`):
  checkout → `pnpm/action-setup@v4` (versión de `packageManager`) → `setup-node@v4` (Node 24, cache pnpm)
  → `pnpm install --frozen-lockfile` → **Lint (Biome + tipos)** → **Tests unitarios** → **Build**
  → instalar Chromium → **Tests E2E** → subir `.output/chrome-mv3` y `test-results` (siempre, 7 días).

## Reglas

- Orden _fail fast_: lo barato primero (lint, tipos, unitarios) y lo caro al final (build, E2E).
- **`pnpm install --frozen-lockfile`** siempre; nunca `npm install`. La versión de pnpm sale de
  `packageManager` (no la dupliques en el workflow).
- Cada job con `timeout-minutes`.
- Pasos con **nombre en español que describe la puerta** ("Tests E2E (extensión cargada)"), no la herramienta.
- Artefactos de diagnóstico con `if: always()` y retención corta.
- Acciones fijadas a versión mayor oficial (`@v4`); acciones de terceros, fijadas por SHA.
- `permissions:` mínimos si se añaden pasos que usan el token (por defecto, solo lectura).
- Sin secretos en workflows de PR; nada de despliegue/publicación desde `pull_request`.

## Mejoras válidas cuando haga falta

- Cachear navegadores de Playwright (`~/.cache/ms-playwright`, clave con la versión de `@playwright/test`).
- Separar `checks` (lint+unit) y `e2e` en jobs distintos con `needs:` si el E2E se vuelve lento.
- Job de release (`wxt zip`) solo en tags `v*`, con el zip como artefacto.

## Depurar un fallo

1. Identifica **el paso** que falla (el nombre del paso basta para saber la capa).
2. Reprodúcelo local con el mismo comando: `npx pnpm@10 lint` / `test` / `build` / `test:e2e`.
3. E2E: descarga `extension-y-trazas` y abre el trace (`npx playwright show-trace`).
4. Diferencias de entorno típicas: Node distinto, lockfile desactualizado, fuentes/locale, zona horaria.
5. No reintentes a ciegas: el `retries: 1` de Playwright en CI ya absorbe ruido real; otro fallo es un bug.

## Anti-patrones

- `continue-on-error: true` para que "pase".
- Instalar dependencias dos veces o sin lockfile.
- Workflows que solo funcionan en `main` y rompen en forks.

## Legibilidad

Un fallo de CI debe decir qué puerta y qué archivo fallaron sin leer el log entero: nombres de
paso claros, reporter `github` de Playwright (anota el archivo y la línea) y mensajes de error accionables.
