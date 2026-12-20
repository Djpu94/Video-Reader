/*
 * Archivos desde las páginas de la extensión (prompt 9): descargar un texto y leer el que elige
 * la persona. Sin permisos extra: un enlace con `download` y File.text().
 */

/** Descarga `text` como archivo `name` (UTF-8, con BOM para que Windows lo abra bien). */
export function downloadText(text: string, name: string, type = 'text/plain'): void {
  const blob = new Blob(['\uFEFF', text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // El navegador ya tiene el contenido; se libera después de que empiece la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export class FileTooLargeError extends Error {
  override readonly name = 'FileTooLargeError';
}

/** Texto de un archivo elegido, con un límite de tamaño. */
export async function readTextFile(file: Blob, maxBytes: number): Promise<string> {
  if (file.size > maxBytes) throw new FileTooLargeError(`${file.size} > ${maxBytes}`);
  return file.text();
}
