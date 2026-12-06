/**
 * An image addressed by what it is rather than by where it currently lives.
 *
 * <p>The URL of a stored image is temporary — it is signed, it expires, and it is signed again —
 * while the pixels behind it do not change. Views therefore hold a source, whose {@link key} is
 * stable for as long as the image is, and the decode cache is keyed by that.
 */
export interface ImageSource {
  /** Identity: two sources with the same key are the same pixels. */
  readonly key: string

  /** URLs to try, in order. The first that loads wins; an empty list means the image is gone. */
  urls(): Promise<(string | null)[]>

  /** Drops the current URLs, so the next {@link urls} call produces fresh ones. */
  invalidate(): void

  /**
   * Whether a failed load means the URLs went stale (an expired signature), so fresh ones from
   * {@link urls} after {@link invalidate} are worth one more try. Defaults to {@link isUrlRejection}:
   * HTTP 400, 401 and 403.
   */
  shouldRefresh?(error: unknown): boolean

  /** Downloads one of the URLs; defaults to the view's `fetch` option, or `fetch` itself. */
  fetch?(url: string, init: { signal?: AbortSignal; cache: RequestCache }): Promise<Blob>
}

export function isImageSource(value: unknown): value is ImageSource {
  if (value === null || typeof value !== "object") {
    return false
  }
  const candidate = value as Partial<ImageSource>
  return typeof candidate.key === "string" && typeof candidate.urls === "function"
}

/** An image that is already a URL, which is its own identity: a new URL is a new image. */
export function staticImageSource(url: string, fallbackUrl?: string | null): ImageSource {
  const urls = [url, fallbackUrl ?? null]
  return {
    key: url,
    urls: () => Promise.resolve(urls),
    invalidate: () => {},
  }
}
