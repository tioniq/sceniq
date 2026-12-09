import type { IDisposable } from "@tioniq/disposiq"
import { isVariableOf, type Var } from "@tioniq/eventiq"
import { Drawable } from "./drawable"
import { RectBounds } from "./graphics/rect-bounds"
import { createCanvasElement } from "./utils/dom"

/**
 * Paints a {@link ViewportCache}'s content. The context's transform maps world units to the cache's
 * pixels, which are the screen's device pixels; `area` is the world rectangle the cache covers (the
 * screen and its margin) and `pixelsPerUnit` its pixels per world unit. Lines meant to keep their width
 * on screen are `width * dpr / pixelsPerUnit` units wide.
 */
export type ViewportPaint = (context: CanvasRenderingContext2D, area: RectBounds, pixelsPerUnit: number) => void

export interface ViewportCacheOptions {
  readonly paint: ViewportPaint
  /** How far past each edge of the screen the cache reaches, as a fraction of the screen's side. Default 0.25. */
  readonly margin?: number
  /** How far the camera may zoom in or out from the cache before it is painted again. Default 1.6. */
  readonly stretch?: number
  /**
   * Whether the camera is being moved: while it is, the cache is slid and stretched; once it is not, a
   * cache not painted for the very view is painted again. A variable is followed. Without it the cache
   * goes by {@link settleDelay}.
   */
  readonly moving?: Var<boolean>
  /**
   * Without `moving`: how long after the camera's last change (ms) the cache is painted again for the
   * view it came to rest at. Default 150.
   */
  readonly settleDelay?: number
}

const DEFAULT_MARGIN = 0.25
const DEFAULT_STRETCH = 1.6
const DEFAULT_SETTLE_DELAY = 150

/**
 * Content that is costly to paint (a continent's coasts and rivers, thousands of paths), painted once
 * into a bitmap covering the screen and a margin round it, then slid and stretched while the camera
 * pans and zooms, and painted afresh only when the view leaves the margin, zooms past `stretch`, or
 * comes to rest. A layer repaints all of its components on every camera move, so a whole map stroked
 * again each frame of a pan is what this saves.
 *
 * Painted at the device pixels of the screen, at rest pixel for pixel. For a camera that only scales
 * and translates (no rotation). Call {@link refresh} when the content changes, and {@link dispose} to
 * free the bitmap.
 */
export class ViewportCache extends Drawable implements IDisposable {
  private readonly _paint: ViewportPaint
  private readonly _margin: number
  private readonly _stretch: number
  private readonly _moving: Var<boolean> | null
  private readonly _settleDelay: number
  private _canvas: HTMLCanvasElement | null = null
  private _context: CanvasRenderingContext2D | null = null
  /** The world rectangle the bitmap covers, and its pixels per unit. */
  private _area: RectBounds | null = null
  private _scale = 0
  /** The screen's size and transform the bitmap was painted for. */
  private _forWidth = 0
  private _forHeight = 0
  private _forMatrix: DOMMatrix | null = null
  /** The transform of the last draw, to tell a moving camera. */
  private _lastMatrix: DOMMatrix | null = null
  private _stale = true
  private _settled = true
  private _timer: ReturnType<typeof setTimeout> | null = null
  private _unsubscribe: IDisposable | null = null
  private _disposed = false

  constructor(options: ViewportCacheOptions) {
    super()
    this._paint = options.paint
    this._margin = Math.max(0, options.margin ?? DEFAULT_MARGIN)
    this._stretch = Math.max(1, options.stretch ?? DEFAULT_STRETCH)
    this._settleDelay = Math.max(0, options.settleDelay ?? DEFAULT_SETTLE_DELAY)
    const moving = options.moving
    this._moving = isVariableOf<boolean>(moving) ? moving : null
    if (this._moving) {
      this._unsubscribe = this._moving.subscribeSilent(now => {
        if (!now) {
          this.invalidate()
        }
      })
    }
  }

  /** The bitmap, or null before the first draw. For inspection and tests. */
  get cacheCanvas(): HTMLCanvasElement | null {
    return this._canvas
  }

  /** The world rectangle the bitmap covers, or null before the first draw. */
  get area(): RectBounds | null {
    return this._area
  }

  /** The content changed: it is painted again in the next frame. */
  refresh(): void {
    this._stale = true
    this.invalidate()
  }

  draw(context: CanvasRenderingContext2D): void {
    if (this._disposed) {
      return
    }
    const matrix = context.getTransform()
    const scale = Math.hypot(matrix.a, matrix.b)
    const width = context.canvas.width
    const height = context.canvas.height
    if (!(scale > 0) || width === 0 || height === 0) {
      return
    }
    const view = new RectBounds(-matrix.e / scale, -matrix.f / scale, width / scale, height / scale)
    const moved = this._lastMatrix !== null && !sameMatrix(this._lastMatrix, matrix)
    this._lastMatrix = matrix
    if (moved && !this._moving) {
      this._settled = false
      this._armSettle()
    }
    const moving = this._moving ? this._moving.value : !this._settled
    const exact = this._forMatrix !== null && sameMatrix(this._forMatrix, matrix) && this._forWidth === width && this._forHeight === height
    const area = this._area
    const stale =
      this._stale ||
      area === null ||
      this._forWidth !== width ||
      this._forHeight !== height ||
      (!moving && !exact) ||
      this._scale / scale > this._stretch ||
      scale / this._scale > this._stretch ||
      view.x < area.x ||
      view.y < area.y ||
      view.right > area.right ||
      view.bottom > area.bottom
    if (stale) {
      this._paintFor(matrix, scale, view, width, height)
    }
    const canvas = this._canvas
    const drawn = this._area
    if (!canvas || !drawn || canvas.width === 0) {
      return
    }
    context.save()
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.drawImage(
      canvas,
      (drawn.x - view.x) * scale,
      (drawn.y - view.y) * scale,
      drawn.width * scale,
      drawn.height * scale,
    )
    context.restore()
  }

  private _paintFor(matrix: DOMMatrix, scale: number, view: RectBounds, width: number, height: number): void {
    // Whole pixels of margin, so that at rest the bitmap lands on the screen's pixels exactly.
    const marginX = Math.round(width * this._margin)
    const marginY = Math.round(height * this._margin)
    const cacheWidth = width + 2 * marginX
    const cacheHeight = height + 2 * marginY
    if (!this._canvas) {
      this._canvas = createCanvasElement()
      this._context = this._canvas.getContext("2d")
    }
    const canvas = this._canvas
    const context = this._context
    if (!context) {
      return
    }
    if (canvas.width !== cacheWidth || canvas.height !== cacheHeight) {
      canvas.width = cacheWidth
      canvas.height = cacheHeight
    } else {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, cacheWidth, cacheHeight)
    }
    const area = new RectBounds(view.x - marginX / scale, view.y - marginY / scale, cacheWidth / scale, cacheHeight / scale)
    context.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale)
    context.save()
    try {
      this._paint(context, area, scale)
    } finally {
      context.restore()
    }
    this._area = area
    this._scale = scale
    this._forMatrix = matrix
    this._forWidth = width
    this._forHeight = height
    this._stale = false
  }

  private _armSettle(): void {
    if (this._timer !== null) {
      clearTimeout(this._timer)
    }
    this._timer = setTimeout(() => {
      this._timer = null
      this._settled = true
      if (!this._disposed) {
        this.invalidate()
      }
    }, this._settleDelay)
  }

  /** Frees the bitmap and stops following `moving`. */
  dispose(): void {
    if (this._disposed) {
      return
    }
    this._disposed = true
    if (this._timer !== null) {
      clearTimeout(this._timer)
      this._timer = null
    }
    this._unsubscribe?.dispose()
    this._unsubscribe = null
    if (this._canvas) {
      // Safari counts a canvas's memory until its size is gone.
      this._canvas.width = 0
      this._canvas.height = 0
    }
    this._canvas = null
    this._context = null
    this._area = null
  }
}

function sameMatrix(a: DOMMatrix, b: DOMMatrix): boolean {
  return a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d && a.e === b.e && a.f === b.f
}
