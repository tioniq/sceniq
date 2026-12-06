import { createCanvasElement, getMeasureContext } from "./utils/dom"
import type { PointerActionEvent } from "./input/pointer-action-event"
import { type DrawState, View, type ViewOptions } from "./view"
import { ViewBox } from "./layouts/view-box"
import { RectBounds } from "./graphics/rect-bounds"
import { LazyEventDispatcher } from "@tioniq/eventiq"
import { LayoutContext } from "./layouts/layout-context"
import { Point } from "./geo/point"
import { Size } from "./geo/size"

export interface CachedViewOptions extends ViewOptions {
  child: View
  /**
   * A fixed bitmap size, in pixels, for the cache. Without it (the default) the cache follows the
   * pixels the view covers on screen: the device pixel ratio and the camera's zoom.
   */
  cacheSize?: Size | null | ((child: View) => Size)
  /**
   * The largest side of the cache bitmap, in pixels, when it follows the screen. Zoomed in past it the
   * cache stops getting sharper rather than growing without limit. Default 4096.
   */
  maxCacheSide?: number
}

/** The cache is redrawn when the screen scale moves past the next step of this factor. */
const SCALE_STEP = Math.SQRT2
/** Laid-out views outside these bounds are not drawn; the cache must see the whole child. */
const EVERYWHERE = /* @__PURE__ */ new RectBounds(-1e9, -1e9, 2e9, 2e9)

/**
 * Draws its child once into a bitmap and then draws the bitmap, until the child changes. Useful for a
 * complicated view (many paths, an SVG, long text) that moves or is drawn often but rarely changes.
 *
 * The bitmap is drawn at the resolution the view is shown at: device pixels per unit, read from the
 * transform it is drawn with, so it stays sharp on hi-DPI screens and when the camera zooms in. The
 * resolution moves in steps of √2, so a zoom redraws the cache now and then, not every frame.
 */
export class CachedView extends View {
  private readonly _child: View
  private readonly _cacheSize: ((child: View) => Size) | null
  private readonly _maxCacheSide: number
  private _cache: HTMLCanvasElement | null = null
  private _cacheBounds: RectBounds | null = null
  /** Bitmap pixels per unit of the cache, or 0 when it has a fixed size. */
  private _cacheScale = 0
  /** The child's layout the cache was drawn from, at the origin: pointer input goes to the child through it. */
  private _childState: DrawState | null = null

  constructor(options: CachedViewOptions) {
    super(options)
    const child = options?.child
    if (!child) {
      throw new Error("CachedView: child is required")
    }
    this._child = child
    this._maxCacheSide = options.maxCacheSide ?? 4096
    if (options.cacheSize == null) {
      this._cacheSize = null
    } else if (typeof options.cacheSize === "function") {
      this._cacheSize = options.cacheSize
    } else if (options.cacheSize instanceof Size) {
      const size = options.cacheSize
      this._cacheSize = () => size
    } else {
      throw new Error("CachedView: cacheSize must be a Size or a function")
    }
    this.registerEvent(
      new LazyEventDispatcher(dispatcher => {
        // The child may have changed while nothing was listening.
        this._reset()
        return this._child.onChanged.subscribe(() => {
          this._reset()
          dispatcher.dispatch()
        })
      }),
    )
  }

  /** The child this view draws. */
  get child(): View {
    return this._child
  }

  /** The current cache bitmap, or null before the first draw or after a change. For inspection and tests. */
  get cacheCanvas(): HTMLCanvasElement | null {
    return this._cache
  }

  protected doGetDrawBounds(_measuredBox: ViewBox): RectBounds {
    if (!this._cacheBounds) {
      this._cacheBounds = this._measureChild()
    }
    return this._cacheBounds ?? RectBounds.zero
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const bounds = state.localBounds
    if (bounds.width === 0 || bounds.height === 0) {
      return
    }
    if (this._cacheSize === null) {
      // Device pixels per unit here: the DPR, the camera's zoom and any scale of this view or its parents.
      const transform = context.getTransform()
      const wanted = cacheScaleFor(Math.hypot(transform.a, transform.b))
      if (!this._cache || this._cacheScale !== wanted) {
        this._cacheIt(wanted)
      }
    } else if (!this._cache) {
      this._cacheIt(0)
    }
    const cache = this._cache
    if (!cache || cache.width === 0 || cache.height === 0) {
      return
    }
    context.drawImage(cache, bounds.x, bounds.y, bounds.width, bounds.height)
  }

  /**
   * Pointer input goes to the child as if it were drawn here, so a cached button still clicks; what
   * the child does not take, this view handles as any view does.
   */
  override handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    if (!this.visible.value || !this.enabled.value) {
      return false
    }
    if (!this._childState) {
      this._measureChild()
    }
    const childState = this._childState
    if (childState) {
      const local = action.type === "leave" ? action : this.toLocalAction(action, state)
      const placed = childState.shiftGlobal(state.globalOffset.add(this.location.value))
      if (this._child.handleMouseAction(local, placed)) {
        return true
      }
    }
    return super.handleMouseAction(action, state)
  }

  private _reset(): void {
    this._cacheBounds = null
    this._cache = null
    this._cacheScale = 0
    this._childState = null
  }

  private _measureChild(): RectBounds | null {
    // The shared measuring context: laying out needs a context, not a new canvas on every change.
    const context = getMeasureContext() as CanvasRenderingContext2D | null
    if (!context) {
      return null
    }
    const state = this._child.getDrawState(new LayoutContext(context, ViewBox.max, Point.zero, EVERYWHERE))
    this._childState = state
    return state ? state.localBounds : null
  }

  /** Draws the child into a new bitmap at `scale` pixels per unit, or at the fixed cache size when `scale` is 0. */
  private _cacheIt(scale: number): void {
    const canvas = this._cache ?? createCanvasElement()
    const context = canvas.getContext("2d")
    if (!context) {
      return
    }
    const drawState = this._child.getDrawState(new LayoutContext(context, ViewBox.max, Point.zero, EVERYWHERE))
    if (!drawState) {
      this._cache = null
      this._cacheBounds = null
      return
    }
    const bounds = drawState.localBounds
    let width: number
    let height: number
    if (scale > 0) {
      const largest = Math.max(bounds.width, bounds.height) * scale
      const effective = largest > this._maxCacheSide ? (scale * this._maxCacheSide) / largest : scale
      width = Math.max(1, Math.ceil(bounds.width * effective - 1e-6))
      height = Math.max(1, Math.ceil(bounds.height * effective - 1e-6))
    } else {
      const cacheSize = this._cacheSize
      if (cacheSize === null) {
        // A zero scale comes only with a fixed cache size.
        return
      }
      const size = cacheSize(this._child)
      width = Math.max(1, Math.round(size.width))
      height = Math.max(1, Math.round(size.height))
    }
    // Setting the size clears the bitmap and resets the transform.
    canvas.width = width
    canvas.height = height
    if (bounds.width > 0 && bounds.height > 0) {
      context.setTransform(width / bounds.width, 0, 0, height / bounds.height, -bounds.x * (width / bounds.width), -bounds.y * (height / bounds.height))
      this._child.draw(context, drawState)
    }
    this._cache = canvas
    this._cacheBounds = bounds
    this._cacheScale = scale
    this._childState = drawState
  }
}

/** The cache scale for a screen scale: the next step of √2 at or above it, so the cache is never blurrier than the screen. */
export function cacheScaleFor(screenScale: number): number {
  if (!(screenScale > 0) || !Number.isFinite(screenScale)) {
    return 1
  }
  const steps = Math.ceil(Math.log(screenScale) / Math.log(SCALE_STEP) - 1e-9)
  // Rounded, so even steps are exact powers of two (√2 ** 2 is 2.0000000000000004).
  return Math.round(SCALE_STEP ** steps * 1e9) / 1e9
}
