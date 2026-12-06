/** The Path2D last built for an item, with the source string it was built from. */
const cache = new WeakMap<object, { source: string; path: Path2D }>()

/**
 * The Path2D for an SVG item, parsed once and reused on every draw. It is built again only if the
 * item's source string (`d`, `points`) changed since, so editing a parsed item still works.
 */
export function cachedPath(item: object, source: string, build: (source: string) => Path2D): Path2D {
  const entry = cache.get(item)
  if (entry !== undefined && entry.source === source) {
    return entry.path
  }
  const path = build(source)
  cache.set(item, { source, path })
  return path
}
