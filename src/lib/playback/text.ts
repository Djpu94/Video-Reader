import type { Cue } from '../contracts';

/** Hook del pipeline de texto antes de hablar. Devolver '' hace que la frase no se lea. */
export type TransformText = (cue: Cue) => string;

/** Por ahora no hace nada; los filtros llegan en el prompt 8. */
export const identityTransform: TransformText = (cue) => cue.text;
