/*
 * Descargas grandes (modelos de traducción y de voz): en streaming, con avance por bytes y
 * cancelables. La verificación con SHA-256 la hace quien guarda el archivo.
 */

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface DownloadBytesOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal | undefined;
  /** Bytes recibidos en cada trozo (para sumar el avance de varios archivos). */
  onBytes?: (received: number) => void;
}

/** Descarga `url` entero a memoria; lanza si la respuesta no es 2xx o se aborta. */
export async function downloadBytes(
  url: string,
  options: DownloadBytesOptions = {},
): Promise<ArrayBuffer> {
  options.signal?.throwIfAborted();
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const response = await doFetch(url, {
    credentials: 'omit',
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  if (!response.body) {
    const whole = await response.arrayBuffer();
    options.onBytes?.(whole.byteLength);
    return whole;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    if (options.signal?.aborted) {
      await reader.cancel();
      options.signal.throwIfAborted();
    }
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    options.onBytes?.(value.byteLength);
  }
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined.buffer;
}
