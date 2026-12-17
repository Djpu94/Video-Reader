/** Recorre `root` (sin ciclos) y devuelve todos los valores de la propiedad `key`. */
export function collectByKey(root: unknown, key: string, limit = 10_000): unknown[] {
  const out: unknown[] = [];
  const stack: unknown[] = [root];
  const seen = new Set<object>();
  let visited = 0;
  while (stack.length && visited++ < 200_000) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null || seen.has(node)) continue;
    seen.add(node);
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === key) {
        out.push(v);
        if (out.length >= limit) return out;
      } else stack.push(v);
    }
  }
  return out;
}
