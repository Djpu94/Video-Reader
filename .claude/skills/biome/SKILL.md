---

name: biome
description: Lint y formato con Biome 2.6 en Lee YouTube. Úsala al editar biome.json, arreglar errores de lint o formato, decidir si suprimir una regla o configurar el lint en CI. Keywords: Biome, lint, format, formatter, rules, biome-ignore, organizeImports, useImportType, CI.
---

# Biome

## Configuración vigente (`biome.json`)

- Formato: 2 espacios, `lineWidth: 100`, comillas simples, punto y coma.
- Lint: preset `recommended` + `useImportType: error`, `noNonNullAssertion: error`,
  `noConsole: error` (permitidos `info`, `warn`, `error`, `debug`; **no** `log`).
- `organizeImports` activo (assist). VCS con `.gitignore` (ignora `.output`, `.wxt`, `node_modules`).
- `files.includes` excluye `.claude/**`: el formateador de Markdown inserta una línea en blanco
  tras el `---` del frontmatter de las skills.
- Comandos: `npx pnpm@10 lint` (= `biome check . && tsc --noEmit`) y `npx pnpm@10 lint:fix`.

## Reglas

- **Una sola herramienta** de lint + formato. Sin ESLint ni Prettier.
- El formato no se discute en review: lo decide `lint:fix`. Ejecuta `lint:fix` antes de commitear.
- Añadir una regla al `biome.json` requiere una razón escrita en el PR.
- **No suprimas inline sin explicar el porqué**:

  ```ts
  // biome-ignore lint/correctness/noEmptyPattern: firma de fixtures de Playwright
  ```

  Hoy hay una única supresión en el repo; que siga siendo excepcional.
- Prefiere arreglar a suprimir. Arreglos típicos del proyecto:

| Regla                                     | Arreglo                                                     |
| ----------------------------------------- | ----------------------------------------------------------- |
| `noNonNullAssertion`                      | Guard, desestructurar con comprobación, o mejor tipo        |
| `useImportType`                           | `import type { X }`                                         |
| `noConsole` (`console.log`)               | `console.debug` con prefijo (`[Lee YouTube …]`) o quitarlo  |
| `a11y/useKeyWithClickEvents`              | Usa `<button>`; no `onClick` en `div`                       |
| `a11y/noSvgWithoutTitle`                  | `aria-hidden="true"` si es decorativo, `<title>` si informa |
| `complexity/noImportantStyles`            | Selector más específico (`[hidden]` acotado)                |
| `noUnusedVariables`                       | Bórrala o prefija `_` si la firma la exige                  |
| comma operator / expresión como sentencia | Sentencias separadas                                        |

- Overrides para `tests/**` solo si es inevitable; mejor tipa los dobles.
- No añadas reglas GritQL propias hasta que el patrón aparezca 3 veces.

## En CI

- `pnpm lint` en el job de CI (ver `github-actions`). Si quieres solo comprobar sin escribir, `biome ci .`.

## Legibilidad

El formato lo decide la herramienta; el revisor se concentra en nombres, estructura y límites.
Si una regla obliga a escribir código menos legible, se discute cambiar la regla — no se
retuerce el código ni se suprime en silencio.
