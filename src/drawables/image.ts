import { type DrawState, View, type ViewOptions } from "../view"
import { Size, type SizeLike } from "../geo/size"
import { FuncVar, generalEqualityComparer, isVariableOf, type IVary, type Var, type VarOrVal, Vary } from "@tioniq/eventiq"
import type { ViewBox } from "../layouts/view-box"
import { RectBounds } from "../graphics/rect-bounds"
import { AbortDisposable, addEventListener, DisposableStore, type Disposiq, emptyDisposable } from "@tioniq/disposiq"
import { type RectRadius, type RectRadiusCorners, getRadius } from "./rect/rounded-rectangle"
import { type ImageSource, isImageSource } from "./image-source"
import { acquireImageLoadSlot } from "./image-load-queue"
import { SharedLoads } from "./shared-loads"
import type { SubscribedResult } from "../live-object"

export type ImageFallbacks = (string | null)[]

/** What an {@link ImageView} can draw as it is: an image element, a bitmap, a canvas or a video frame. */
export type DrawableImage = HTMLImageElement | ImageBitmap | HTMLCanvasElement | OffscreenCanvas | HTMLVideoElement

/**
 * What an {@link ImageView} shows: a URL, URLs to try in turn, an {@link ImageSource}, or a drawable
 * image. An image element still loading is shown once it has loaded.
 */
export type ImageContent = string | null | DrawableImage | ImageFallbacks | ImageSource

export type ImageFit = "cover" | "contain" | "fill" | "none" | "scale-down"

export interface ImageViewOptions extends ViewOptions {
  readonly image?: VarOrVal<ImageContent>
  /**
   * Corner radius. Accepts a single number (all four corners) or per-corner radii
   * (`{ topLeft, topRight, bottomLeft, bottomRight }`).
   */
  readonly radius?: VarOrVal<RectRadius>
  readonly fit?: ImageFit
  readonly onImageLoaded?: (image: ImageBitmap, view: ImageView) => void
  readonly onImageLoadFailed?: (error: unknown) => void
  /** Images loaded from a URL are downscaled on decode to fit this size; the aspect ratio is kept. */
  readonly maxDecodeSize?: Size
  /**
   * Lower downloads sooner. The download waits for one of a few shared slots, which go to the
   * lowest value first, so the images in view are fetched before the rest; it is read again as slots
   * free up, a few times a second, so it can follow the camera. Without it the image is fetched at once.
   */
  readonly loadPriority?: () => number
  /**
   * Downloads an image URL (for example, to add headers or go through a service worker). Defaults to
   * `fetch(url, { mode: "cors" })`. An {@link ImageSource} with its own `fetch` uses that instead.
   */
  readonly fetch?: ImageFetcher
}

type LoadPriority = (() => number) | null

/** Downloads an image; throw an {@link ImageFetchError} for an HTTP failure so its status can be judged. */
export type ImageFetcher = (url: string, init: { signal?: AbortSignal; cache: RequestCache }) => Promise<Blob>

/**
 * An image from a URL, an {@link ImageSource}, a bitmap or an element, drawn to fit its box (`fit`)
 * with optional rounded corners. Downloads go through a shared priority queue that favours images
 * near the middle of the screen, are shared between views of the same URL, are aborted when no view
 * needs them, and are decoded no larger than `maxDecodeSize`.
 */
export class ImageView extends View {
  private readonly _image = new Vary<DrawableImage | null>(null, generalEqualityComparer)
  private readonly _imageLoadedCallback?: (image: ImageBitmap, view: ImageView) => void
  private readonly _imageLoadFailedCallback?: (error: unknown) => void
  private readonly _imageVar: IVary<ImageContent>
  private readonly _radius: IVary<RectRadiusCorners>
  private readonly _fit: Vary<ImageFit>
  private readonly _maxDecodeSize: Size | null
  private readonly _loadPriority: LoadPriority
  private readonly _fetch: ImageFetcher | null

  constructor(options?: ImageViewOptions) {
    super(options)
    this._maxDecodeSize = options?.maxDecodeSize ?? null
    this._loadPriority = options?.loadPriority ?? null
    this._fetch = options?.fetch ?? null
    this._imageLoadedCallback = options?.onImageLoaded
    this._imageLoadFailedCallback = options?.onImageLoadFailed
    // The source is followed while the view is live (see handleSubscribed), not as an invalidator: a
    // new source is drawn once it has loaded.
    const image = options?.image ?? null
    this._imageVar = isVariableOf<ImageContent>(image) ? followVar(image) : new Vary<ImageContent>(image)
    const radiusOption = options?.radius
    this._radius = this.createVary(
      isVariableOf<RectRadius>(radiusOption) ? radiusOption.map(getRadius) : getRadius(radiusOption),
      generalEqualityComparer,
    )
    this._fit = this.createVar(options?.fit ?? "cover")
    this.registerVar(this._image)
  }

  protected override handleSubscribed(): SubscribedResult {
    return this._imageVar.subscribeDisposable(image => {
      if (isDrawableImage(image)) {
        return this._showElement(image)
      }
      this._image.value = null
      if (typeof image === "string") {
        return this._loadImage(image)
      }
      if (Array.isArray(image)) {
        return this._loadImageWithFallbacks(image)
      }
      if (isImageSource(image)) {
        return this._loadImageSource(image)
      }
      if (image) {
        console.debug("ImageView: Unsupported image type", image)
      }
      return emptyDisposable
    })
  }

  /** Shows an image element, a canvas or a video; an image or video still loading once it has loaded. */
  private _showElement(image: DrawableImage): Disposiq {
    if (isReady(image)) {
      this._image.value = image
      return emptyDisposable
    }
    this._image.value = null
    const store = new DisposableStore()
    const ready = () => {
      if (store.disposed) return
      store.dispose()
      if (isReady(image)) {
        this._image.value = image
      }
    }
    const failed = (event: Event) => {
      if (store.disposed) return
      store.dispose()
      this._imageLoadFailedCallback?.(event)
    }
    const element = image as HTMLImageElement | HTMLVideoElement
    store.add(addEventListener(element, element instanceof HTMLImageElement ? "load" : "loadeddata", ready))
    store.add(addEventListener(element, "error", failed))
    return store
  }

  private _loadImage(url: string): Disposiq {
    if (!url) {
      return emptyDisposable
    }
    const disposable = new AbortDisposable()
    loadImageAsync(url, disposable.signal, this._maxDecodeSize, this._loadPriority, this._fetch)
      .then(image => {
        if (disposable.disposed) {
          return
        }
        this._image.value = image
        this._imageLoadedCallback?.(image, this)
      })
      .catch(error => {
        if (disposable.disposed) {
          return
        }
        console.warn(`Failed to load image ${url}`, error)
        this._imageLoadFailedCallback?.(error)
      })
    return disposable
  }

  private _loadImageSource(source: ImageSource): Disposiq {
    const disposable = new AbortDisposable()
    loadImageSourceAsync(source, disposable.signal, this._maxDecodeSize, this._loadPriority, this._fetch)
      .then(image => {
        if (disposable.disposed) {
          return
        }
        this._image.value = image
        this._imageLoadedCallback?.(image, this)
      })
      .catch(error => {
        if (disposable.disposed) {
          return
        }
        console.warn(`Failed to load image ${source.key}`, error)
        this._imageLoadFailedCallback?.(error)
      })
    return disposable
  }

  private _loadImageWithFallbacks(fallbacks: ImageFallbacks): Disposiq {
    if (fallbacks.length === 0) {
      return emptyDisposable
    }
    const disposable = new AbortDisposable()
    let index = 0
    const loadNext = () => {
      if (disposable.disposed) {
        return
      }
      if (index >= fallbacks.length) {
        const message = "Failed to load image from all sources"
        console.warn(message)
        this._image.value = null
        this._imageLoadFailedCallback?.(new Error(message))
        return
      }
      const url = fallbacks[index++]
      if (!url) {
        loadNext()
        return
      }
      loadImageAsync(url, disposable.signal, this._maxDecodeSize, this._loadPriority, this._fetch)
        .then(image => {
          if (disposable.disposed) {
            return
          }
          this._image.value = image
          this._imageLoadedCallback?.(image, this)
        })
        .catch(loadNext)
    }
    loadNext()
    return disposable
  }

  get radius(): Var<RectRadiusCorners> {
    return this._radius
  }

  /** Like every bound view property, a value set here holds until a bound radius variable changes. */
  set radius(value: RectRadius) {
    this._radius.value = getRadius(value)
  }

  get fit(): Var<ImageFit> {
    return this._fit
  }

  set fit(value: ImageFit) {
    this._fit.value = value
  }

  /** What the view shows, as given: a URL, URLs, an image source or a drawable image. */
  get image(): Var<ImageContent> {
    return this._imageVar
  }

  /** Shows something else; loaded like the `image` option, and kept when the view is shown again. */
  set image(value: ImageContent) {
    this._imageVar.value = value
  }

  /** The image ready to draw: null until it has loaded. */
  get loadedImage(): Var<DrawableImage | null> {
    return this._image
  }

  get imageSize(): Size {
    const image = this._image.value
    return image ? imageSize(image) : Size.zero
  }

  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    if (typeof measuredBox.width === "number" && typeof measuredBox.height === "number") {
      return RectBounds.fromSize(measuredBox as SizeLike)
    }
    const image = this._image.value
    if (!image) {
      return RectBounds.fromSize(measuredBox.getRealSize(Size.zero))
    }
    const { width: imageWidth, height: imageHeight } = imageSize(image)
    const naturalSize = new Size(imageWidth, imageHeight)
    const fit = this._fit.value

    // For "fill" and "none", aspect ratio is not preserved by the fit logic
    // (or, for "none", the image is drawn at its natural size regardless of the box),
    // so any intrinsic axis falls back to the image's natural dimension — matching
    // CSS semantics for replaced elements without an aspect-ratio constraint.
    if (fit === "fill" || fit === "none" || imageWidth === 0 || imageHeight === 0) {
      return RectBounds.fromSize(measuredBox.getRealSize(naturalSize))
    }

    // Aspect-preserving fits: "contain", "cover", "scale-down".
    // If one axis is constrained to a concrete value (explicit number or "max" which
    // resolves to maxWidth/maxHeight), derive the other axis from the image aspect
    // ratio so the reported bounds reflect the area the image will actually occupy.
    const widthFixed =
      typeof measuredBox.width === "number"
        ? measuredBox.width
        : measuredBox.width === "max"
          ? measuredBox.maxWidth
          : null
    const heightFixed =
      typeof measuredBox.height === "number"
        ? measuredBox.height
        : measuredBox.height === "max"
          ? measuredBox.maxHeight
          : null

    let preferredWidth = imageWidth
    let preferredHeight = imageHeight

    if (widthFixed !== null && heightFixed === null) {
      let derivedHeight = (widthFixed * imageHeight) / imageWidth
      if (fit === "scale-down" && derivedHeight > imageHeight) {
        derivedHeight = imageHeight
      }
      preferredHeight = derivedHeight
    } else if (heightFixed !== null && widthFixed === null) {
      let derivedWidth = (heightFixed * imageWidth) / imageHeight
      if (fit === "scale-down" && derivedWidth > imageWidth) {
        derivedWidth = imageWidth
      }
      preferredWidth = derivedWidth
    }

    return RectBounds.fromSize(measuredBox.getRealSize(new Size(preferredWidth, preferredHeight)))
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const image = this._image.value
    if (!image) {
      return
    }
    const radius = this._radius.value
    const hasRadius = radius.topLeft > 0 || radius.topRight > 0 || radius.bottomRight > 0 || radius.bottomLeft > 0
    const fit = this._fit.value

    const width = state.localBounds.width
    const height = state.localBounds.height
    const { width: imageWidth, height: imageHeight } = imageSize(image)
    if (imageWidth === 0 || imageHeight === 0) {
      return
    }

    let dx = 0
    let dy = 0
    let dw = width
    let dh = height

    if (fit !== "fill") {
      const scaleX = width / imageWidth
      const scaleY = height / imageHeight
      let scale = 1
      switch (fit) {
        case "contain":
          scale = Math.min(scaleX, scaleY)
          break
        case "cover":
          scale = Math.max(scaleX, scaleY)
          break
        case "none":
          scale = 1
          break
        case "scale-down":
          scale = Math.min(1, scaleX, scaleY)
          break
      }
      dw = imageWidth * scale
      dh = imageHeight * scale
      dx = (width - dw) / 2
      dy = (height - dh) / 2
    }

    const needsClip =
      hasRadius ||
      fit === "cover" ||
      fit === "none" ||
      (fit === "scale-down" && (imageWidth > width || imageHeight > height))

    if (needsClip) {
      context.save()
      context.beginPath()
      if (hasRadius) {
        // Per-corner clip path. `roundRect` takes [topLeft, topRight, bottomRight, bottomLeft],
        // matching RoundedRectangleView.
        context.roundRect(0, 0, width, height, [
          radius.topLeft,
          radius.topRight,
          radius.bottomRight,
          radius.bottomLeft,
        ])
      } else {
        context.rect(0, 0, width, height)
      }
      context.closePath()
      context.clip()
    }

    context.drawImage(image, dx, dy, dw, dh)

    if (needsClip) {
      context.restore()
    }
  }
}

const pendingImageLoads = /* @__PURE__ */ new SharedLoads<ImageBitmap>()
const imageBitmapCache = /* @__PURE__ */ new Map<string, WeakRef<ImageBitmap>>()

async function loadImageAsync(
  url: string,
  signal?: AbortSignal,
  maxSize?: Size | null,
  priority: LoadPriority = null,
  fetcher: ImageFetcher | null = null,
): Promise<ImageBitmap> {
  const key = maxSize ? `${url}#${Math.round(maxSize.width)}x${Math.round(maxSize.height)}` : url
  const cachedRef = imageBitmapCache.get(key)

  if (cachedRef) {
    const cachedBitmap = cachedRef.deref()
    if (cachedBitmap) {
      return cachedBitmap
    }
    imageBitmapCache.delete(key)
  }

  return pendingImageLoads.load(key, signal, priority, (loadSignal, loadPriority) =>
    decodeImage(url, maxSize, loadSignal, loadPriority, fetcher).then(bitmap => {
      imageBitmapCache.set(key, new WeakRef(bitmap))
      return bitmap
    }),
  )
}

/**
 * The default {@link ImageSource.shouldRefresh}: an HTTP 400, 401 or 403, which is how a signed URL
 * that expired is refused (S3, for one, answers an expired session token with 400). Fresh URLs may
 * load; a 404 or a server fault would not change, so it is not retried.
 */
export function isUrlRejection(error: unknown): boolean {
  if (!(error instanceof ImageFetchError)) {
    return false
  }
  const status = error.status
  return status === 400 || status === 401 || status === 403
}

/** The HTTP status behind a failed image load, so a caller can tell "expired" from "gone". */
export class ImageFetchError extends Error {
  constructor(readonly status: number, url: string) {
    super(`Image request failed with ${status}: ${url}`)
  }
}

async function decodeImage(
  url: string,
  maxSize?: Size | null,
  signal?: AbortSignal,
  priority: LoadPriority = null,
  fetcher: ImageFetcher | null = null,
): Promise<ImageBitmap> {
  let blob: Blob | null = null
  const fetchBlob = fetcher ?? defaultFetchImage
  // Only the download holds a slot; decoding runs while the next download is under way.
  const release = priority ? await acquireImageLoadSlot(priority, signal) : null
  try {
    blob = await fetchBlob(url, { signal, cache: "default" })
  } catch (e) {
    if (!(e instanceof TypeError)) {
      throw e
    }
    console.warn("Fetch failed (possible CORS cache conflict), retrying with cache: reload…")
    blob = await fetchBlob(url, { signal, cache: "reload" })
  } finally {
    release?.()
  }
  let bitmap = await createImageBitmap(blob)
  blob = null
  if (maxSize) {
    bitmap = await downscaleBitmap(bitmap, maxSize)
  }
  return bitmap
}

async function defaultFetchImage(url: string, { signal, cache }: { signal?: AbortSignal; cache: RequestCache }): Promise<Blob> {
  const response = await fetch(url, { signal, mode: "cors", cache })
  if (!response.ok) {
    throw new ImageFetchError(response.status, url)
  }
  return await response.blob()
}

/**
 * Decoded bitmaps are cached under the source's own key, so a re-signed URL costs neither a
 * download nor a decode.
 */
async function loadImageSourceAsync(
  source: ImageSource,
  signal?: AbortSignal,
  maxSize?: Size | null,
  priority: LoadPriority = null,
  fetcher: ImageFetcher | null = null,
): Promise<ImageBitmap> {
  const fetchBlob = source.fetch ? source.fetch.bind(source) : fetcher
  const shouldRefresh = source.shouldRefresh ? source.shouldRefresh.bind(source) : isUrlRejection
  const key = maxSize
    ? `${source.key}#${Math.round(maxSize.width)}x${Math.round(maxSize.height)}`
    : source.key
  const cachedRef = imageBitmapCache.get(key)
  if (cachedRef) {
    const cachedBitmap = cachedRef.deref()
    if (cachedBitmap) {
      return cachedBitmap
    }
    imageBitmapCache.delete(key)
  }

  return pendingImageLoads.load(key, signal, priority, async (loadSignal, loadPriority) => {
    let attempt = await decodeFirst(await source.urls(), maxSize, loadSignal, loadPriority, fetchBlob, shouldRefresh)
    // URLs refused in a way fresh ones may fix (an expired signature) are fetched once more, anew;
    // anything else is the image being gone, which new URLs would not change.
    if (!attempt.bitmap && attempt.expired) {
      source.invalidate()
      attempt = await decodeFirst(await source.urls(), maxSize, loadSignal, loadPriority, fetchBlob, shouldRefresh)
    }
    if (!attempt.bitmap) {
      throw attempt.error ?? new Error(`No image for ${source.key}`)
    }
    imageBitmapCache.set(key, new WeakRef(attempt.bitmap))
    return attempt.bitmap
  })
}

async function decodeFirst(
  urls: (string | null)[],
  maxSize?: Size | null,
  signal?: AbortSignal,
  priority: LoadPriority = null,
  fetcher: ImageFetcher | null = null,
  shouldRefresh: (error: unknown) => boolean = isUrlRejection,
): Promise<{ bitmap: ImageBitmap | null; expired: boolean; error?: unknown }> {
  let expired = false
  let error: unknown 
  for (const url of urls) {
    if (!url) {
      continue
    }
    try {
      return { bitmap: await decodeImage(url, maxSize, signal, priority, fetcher), expired: false }
    } catch (e) {
      error = e
      if (shouldRefresh(e)) {
        expired = true
      }
    }
  }
  return { bitmap: null, expired, error }
}

async function downscaleBitmap(bitmap: ImageBitmap, maxSize: Size): Promise<ImageBitmap> {
  const scale = Math.min(maxSize.width / bitmap.width, maxSize.height / bitmap.height)
  if (!(scale < 1)) {
    return bitmap
  }
  try {
    const resized = await createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
      // Bilinear, like drawImage: smoother filters read as blurred next to a full-size image.
      resizeQuality: "low",
    })
    bitmap.close()
    return resized
  } catch {
    return bitmap
  }
}

/** A variable that follows `source` while subscribed; a value set on it holds until `source` changes. */
function followVar<T>(source: Var<T>): IVary<T> {
  return new FuncVar<T>(
    vary =>
      source.subscribe(value => {
        vary.value = value
      }),
    () => source.value,
  )
}

function isDrawableImage(value: unknown): value is DrawableImage {
  return (
    (typeof HTMLImageElement !== "undefined" && value instanceof HTMLImageElement) ||
    (typeof ImageBitmap !== "undefined" && value instanceof ImageBitmap) ||
    (typeof HTMLCanvasElement !== "undefined" && value instanceof HTMLCanvasElement) ||
    (typeof OffscreenCanvas !== "undefined" && value instanceof OffscreenCanvas) ||
    (typeof HTMLVideoElement !== "undefined" && value instanceof HTMLVideoElement)
  )
}

/** Whether an image element has loaded, or a video has a frame; other sources always are. */
function isReady(image: DrawableImage): boolean {
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return image.complete && image.naturalWidth > 0
  }
  if (typeof HTMLVideoElement !== "undefined" && image instanceof HTMLVideoElement) {
    return image.readyState >= 2
  }
  return true
}

function imageSize(image: DrawableImage): Size {
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return new Size(image.naturalWidth || image.width, image.naturalHeight || image.height)
  }
  if (typeof HTMLVideoElement !== "undefined" && image instanceof HTMLVideoElement) {
    return new Size(image.videoWidth, image.videoHeight)
  }
  return new Size(image.width, image.height)
}
