import { Point } from "./geo/point"
import { createConstVar, EventDispatcher, type EventObserver, type Var, Vary } from "@tioniq/eventiq"
import { DisposableAction, DisposableStore, type Disposiq, type IDisposable } from "@tioniq/disposiq"
import { type AnimationInterpolator, animationInterpolators } from "./animation/interpolator"
import type { RectBounds } from "./graphics/rect-bounds"
import { defaultScheduler, type FrameScheduler } from "./update/scheduler"
import { motionDuration } from "./animation/reduced-motion"

export interface CameraOptions {
  /** Device pixels per CSS pixel. The matrix includes it, so world units are CSS pixels at zoom 1. */
  dpr?: Var<number>
  /** The frame loop animations run on. Defaults to {@link defaultScheduler}. */
  scheduler?: FrameScheduler
}

export interface ZoomData {
  zoom: number
  anchor?: Point
}

// biome-ignore lint/suspicious/noConfusingVoidType: an interceptor that returns nothing leaves the zoom as it is; `undefined` would reject functions typed as returning `void`
export type ZoomInterceptor = (data: ZoomData, currentZoom: number) => ZoomData | void | "ignore"

/**
 * The view transform of a {@link Surface}: a mutable matrix from world coordinates to the surface's
 * device pixels. It includes the device pixel ratio, so `currentZoom` 1 shows one world unit per CSS
 * pixel. Zoom anchors are in world coordinates; {@link cssToWorld} converts a CSS-pixel
 * position (such as a pointer event's) to one.
 */
export class Camera implements IDisposable {
  private readonly _onMatrixChanged = new EventDispatcher<DOMMatrixReadOnly>()
  private readonly _zoom = new Vary<number>(1)
  private readonly _matrix: DOMMatrix
  private readonly _zoomInterceptors: ZoomInterceptor[] = []
  private readonly _context: CanvasRenderingContext2D
  private readonly _dpr: Var<number>
  private readonly _scheduler: FrameScheduler
  private readonly _disposables = new DisposableStore()
  private _animation: IDisposable | null = null
  /** The inverse of the matrix, computed when first needed after a change. */
  private _inverse: DOMMatrixReadOnly | null = null

  /** @param context The context whose canvas the camera shows; its size is the screen. */
  constructor(context: CanvasRenderingContext2D, options?: CameraOptions) {
    this._context = context
    this._scheduler = options?.scheduler ?? defaultScheduler
    this._matrix = context.getTransform().translate()
    // First listener, so the inverse is stale for no one.
    this._onMatrixChanged.subscribe(() => {
      this._inverse = null
    })
    if (options?.dpr) {
      let previousDpr = 1
      this._disposables.add(
        options.dpr.subscribe(dpr => {
          const scale = dpr / previousDpr
          previousDpr = dpr
          if (scale === 1) {
            return
          }
          this._matrix.scaleSelf(scale, scale)
          this._onMatrixChanged.dispatch(this._matrix)
        }),
      )
      this._dpr = options.dpr
    } else {
      this._dpr = createConstVar(1)
    }
  }

  dispose(): void {
    this._disposables.dispose()
  }

  get onMatrixChanged(): EventObserver<DOMMatrixReadOnly> {
    return this._onMatrixChanged
  }

  /**
   * How many CSS pixels one world unit takes on screen: 1 at the start. The device pixel ratio is
   * never part of it (the matrix has it on top). Derived from the matrix after every change, however
   * the camera was moved.
   */
  get currentZoom(): Var<number> {
    return this._zoom
  }

  /**
   * World to the surface's device pixels, the device pixel ratio included. Read-only: change it with
   * {@link setMatrix}, {@link zoom} or {@link pan}, so listeners hear of it.
   */
  get matrix(): DOMMatrixReadOnly {
    return this._matrix
  }

  get dpr(): Var<number> {
    return this._dpr
  }

  /** Device pixels to world: the inverse of {@link Camera.matrix}, kept until the matrix changes. */
  get inverseMatrix(): DOMMatrixReadOnly {
    this._inverse ??= this._matrix.inverse()
    return this._inverse
  }

  /** The frame loop the camera's animations run on. */
  get scheduler(): FrameScheduler {
    return this._scheduler
  }

  /** Whether an animation of this camera is running. */
  get animating(): boolean {
    return this._animation !== null
  }

  /** Stops the running animation, if any, where it is. Pan and zoom controls call it when touched. */
  stopAnimation(): void {
    const animation = this._animation
    this._animation = null
    animation?.dispose()
  }

  addZoomInterceptor(interceptor: ZoomInterceptor): Disposiq {
    this._zoomInterceptors.push(interceptor)
    return new DisposableAction(() => {
      const index = this._zoomInterceptors.indexOf(interceptor)
      if (index >= 0) {
        this._zoomInterceptors.splice(index, 1)
      }
    })
  }

  /**
   * Multiplies the zoom by `zoom` about `anchor` (world coordinates; the world origin by default),
   * after the zoom interceptors (`minZoom`/`maxZoom` among them) had their say. False when nothing
   * changed.
   */
  zoom(zoom: number, anchor?: Point): boolean {
    const matrix = this._matrix
    const interceptors = this._zoomInterceptors
    let data: ZoomData = { zoom, anchor }
    const currentZoomValue = this._zoom.value
    for (const interceptor of interceptors) {
      const result = interceptor(data, currentZoomValue)
      if (!result) {
        continue
      }
      if (result === "ignore") {
        return false
      }
      data = result
    }
    const scale = data.zoom
    if (scale === 1 || !(scale > 0) || !Number.isFinite(scale)) {
      return false
    }
    anchor = data.anchor
    if (anchor) {
      matrix.translateSelf(anchor.x, anchor.y)
      matrix.scaleSelf(scale, scale)
      matrix.translateSelf(-anchor.x, -anchor.y)
    } else {
      matrix.scaleSelf(scale, scale)
    }
    this._changed()
    return true
  }

  /**
   * Replaces the matrix (device pixels, the device pixel ratio included, like {@link Camera.matrix}). A zoom
   * outside the interceptors' limits is brought within them about the middle of the screen.
   */
  setMatrix(matrix: DOMMatrixReadOnly): void {
    let next = DOMMatrix.fromMatrix(matrix)
    const wanted = Math.hypot(next.a, next.b) / this._dpr.value
    const allowed = this.limitZoom(wanted)
    if (allowed !== wanted && wanted > 0) {
      const scale = allowed / wanted
      const canvas = this._context.canvas
      const cx = canvas.width / 2
      const cy = canvas.height / 2
      next = new DOMMatrix().translateSelf(cx, cy).scaleSelf(scale, scale).translateSelf(-cx, -cy).multiplySelf(next)
    }
    const current = this._matrix
    if (
      current.a === next.a &&
      current.b === next.b &&
      current.c === next.c &&
      current.d === next.d &&
      current.e === next.e &&
      current.f === next.f
    ) {
      return
    }
    current.setMatrixValue(next.toString())
    this._changed()
  }

  /** Sets the zoom to `zoom` about `anchor` (world coordinates), within the interceptors' limits. */
  zoomTo(zoom: number, anchor?: Point): boolean {
    return this.zoom(zoom / this._zoom.value, anchor)
  }

  pan(delta: Point): void {
    this._matrix.translateSelf(delta.x, delta.y)
    this._onMatrixChanged.dispatch(this._matrix)
  }

  /** After the matrix's scale changed: the zoom follows from it, then listeners hear of it. */
  private _changed(): void {
    const m = this._matrix
    this._zoom.value = Math.hypot(m.a, m.b) / this._dpr.value
    this._onMatrixChanged.dispatch(m)
  }

  panTo(point: Point): void {
    const currentPan = this.getCurrentPan()
    this.pan(point.subtract(currentPan).negate())
  }

  panCenterTo(point: Point): void {
    const canvas = this._context.canvas
    const screenCenter = this.deviceToWorld(new Point(canvas.width / 2, canvas.height / 2))
    this.pan(point.subtract(screenCenter).negate())
  }

  panCenterToAnimated(point: Point, animationOptions?: CameraAnimationOptions): IDisposable {
    const canvas = this._context.canvas
    const startScreenCenter = this.deviceToWorld(new Point(canvas.width / 2, canvas.height / 2))
    return this._animate(progress => {
      this.panCenterTo(startScreenCenter.add(point.subtract(startScreenCenter).multiply(progress)))
    }, animationOptions)
  }

  zoomToAnimated(zoom: number, options?: CameraZoomAnimationOptions): IDisposable {
    zoom = this.limitZoom(zoom)
    const startZoom = this._zoom.value
    const diff = zoom - startZoom
    const anchor = options?.anchor
    return this._animate(progress => {
      const startAnchor = anchor ?? this.getScreenCenterWorld()
      const currentMustBe = startZoom + diff * progress
      const currentIs = this._zoom.value
      const updated = this.zoom(currentMustBe / currentIs, startAnchor)
      if (!updated) {
        this._onMatrixChanged.dispatch(this._matrix)
      }
    }, options)
  }

  /** Shows world point `center` in the middle of the screen at `zoom`, in one step. */
  setView(center: Point, zoom: number): void {
    this.zoomTo(zoom)
    this.panCenterTo(center)
  }

  /**
   * Moves to `center` and `zoom` over time: the centre moves in a straight line and the zoom changes
   * by the same factor every frame, so zooming far in or out looks even. Starting another animation, or
   * {@link stopAnimation}, stops it.
   */
  flyTo(center: Point, zoom: number, options?: CameraAnimationOptions): IDisposable {
    const startCenter = this.getScreenCenterWorld()
    const startZoom = this._zoom.value
    const ratio = this.limitZoom(zoom) / startZoom
    return this._animate(progress => {
      this.setView(startCenter.add(center.subtract(startCenter).multiply(progress)), startZoom * ratio ** progress)
    }, options)
  }

  /**
   * The centre and zoom that fit `rect` (world units) on screen, inside `padding` CSS pixels, within
   * the zoom interceptors' limits (those of `attachZoomPan`'s `minZoom` and `maxZoom` among them).
   */
  viewForBounds(rect: RectBounds, padding?: CameraPadding): { center: Point; zoom: number } {
    const dpr = this._dpr.value
    const canvas = this._context.canvas
    const { top, right, bottom, left } = toPadding(padding)
    const width = Math.max(1, canvas.width / dpr - left - right)
    const height = Math.max(1, canvas.height / dpr - top - bottom)
    const zoomX = rect.width > 0 ? width / rect.width : Infinity
    const zoomY = rect.height > 0 ? height / rect.height : Infinity
    let zoom = Math.min(zoomX, zoomY)
    if (!Number.isFinite(zoom)) {
      zoom = this._zoom.value
    }
    zoom = this.limitZoom(zoom)
    // Uneven padding moves the centre of the free area off the centre of the screen.
    const center = new Point(rect.x + rect.width / 2 + (right - left) / 2 / zoom, rect.y + rect.height / 2 + (bottom - top) / 2 / zoom)
    return { center, zoom }
  }

  /**
   * Zooms and pans so `rect` (world units) fills the screen inside `padding`. With `animate` it flies
   * there (see {@link flyTo}); the result stops the animation. The zoom stays within the interceptors'
   * limits and `maxZoom`, so fitting a single point does not zoom in forever.
   */
  fitBounds(rect: RectBounds, options?: FitBoundsOptions): IDisposable {
    const view = this.viewForBounds(rect, options?.padding)
    const zoom = options?.maxZoom !== undefined ? Math.min(view.zoom, options.maxZoom) : view.zoom
    const animate = options?.animate
    if (animate) {
      return this.flyTo(view.center, zoom, typeof animate === "object" ? animate : { duration: 500, interpolator: animationInterpolators.easeInOut })
    }
    this.stopAnimation()
    this.setView(view.center, zoom)
    return noopDisposable
  }

  /** `zoom` brought within the zoom interceptors' limits, as `zoom()` would bring it. */
  limitZoom(zoom: number): number {
    const current = this._zoom.value
    let data: ZoomData = { zoom: zoom / current }
    for (const interceptor of this._zoomInterceptors) {
      const result = interceptor(data, current)
      if (!result) {
        continue
      }
      if (result === "ignore") {
        return current
      }
      data = result
    }
    return current * data.zoom
  }

  getCurrentPan(): Point {
    const originalPoint = new DOMPoint(0, 0)
    const point = this.inverseMatrix.transformPoint(originalPoint)
    return new Point(point.x, point.y)
  }

  getScreenCenter(): Point {
    const canvas = this._context.canvas
    return new Point(canvas.width / 2, canvas.height / 2)
  }

  getScreenCenterWorld(): Point {
    const canvas = this._context.canvas
    return this.deviceToWorld(new Point(canvas.width / 2, canvas.height / 2))
  }

  getCurrentEnd(): Point {
    const originalPoint = new DOMPoint(this._context.canvas.width, this._context.canvas.height)
    const point = this.inverseMatrix.transformPoint(originalPoint)
    return new Point(point.x, point.y)
  }

  /** A point in CSS pixels from the surface's top-left (a pointer event's position) in world coordinates. */
  cssToWorld(point: Point): Point {
    const dpr = this._dpr.value
    return this.deviceToWorld(new Point(point.x * dpr, point.y * dpr))
  }

  /** A point in the surface's device pixels in world coordinates. */
  deviceToWorld(point: Point): Point {
    const result = this.inverseMatrix.transformPoint(new DOMPoint(point.x, point.y))
    return new Point(result.x, result.y)
  }

  /** A world point in CSS pixels from the surface's top-left. */
  worldToCss(point: Point): Point {
    const device = this.worldToDevice(point)
    const dpr = this._dpr.value
    return new Point(device.x / dpr, device.y / dpr)
  }

  /** A world point in the surface's device pixels. */
  worldToDevice(point: Point): Point {
    const result = this._matrix.transformPoint(new DOMPoint(point.x, point.y))
    return new Point(result.x, result.y)
  }

  private _animate(update: (progress: number) => void, options?: CameraAnimationOptions): IDisposable {
    // One animation at a time: a new one takes over from wherever the last one got to.
    this.stopAnimation()
    // A user who prefers reduced motion gets the end of a camera move at once.
    const duration = motionDuration(options?.duration ?? 1000, options?.ignoreReducedMotion)
    const onFinished = options?.onFinished
    const interpolator = options?.interpolator ?? animationInterpolators.linear
    let animation: IDisposable | null = null
    animation = this._scheduler.animate(update, {
      duration,
      interpolate: progress => interpolator.interpolate(progress),
      onFinished: () => {
        if (this._animation === animation) {
          this._animation = null
        }
        onFinished?.()
      },
    })
    // A zero duration finishes inside animate(); only a running animation is remembered.
    if (duration > 0) {
      this._animation = animation
    }
    return {
      dispose: () => {
        if (this._animation === animation) {
          this._animation = null
        }
        animation?.dispose()
      },
    }
  }
}

const noopDisposable: IDisposable = { dispose() {} }

/** Room kept clear at the screen's edges, in CSS pixels: one number for all four, or each side. */
export type CameraPadding =
  | number
  | { readonly top?: number; readonly right?: number; readonly bottom?: number; readonly left?: number }

export interface FitBoundsOptions {
  /** Room kept clear at the edges, in CSS pixels. Default 0. */
  readonly padding?: CameraPadding
  /** Flies there instead of jumping: true for half a second, eased, or the animation's options. */
  readonly animate?: boolean | CameraAnimationOptions
  /** The largest zoom to use, so a tiny rectangle is not blown up. */
  readonly maxZoom?: number
}

function toPadding(padding: CameraPadding | undefined): { top: number; right: number; bottom: number; left: number } {
  if (padding === undefined) return { top: 0, right: 0, bottom: 0, left: 0 }
  if (typeof padding === "number") return { top: padding, right: padding, bottom: padding, left: padding }
  return { top: padding.top ?? 0, right: padding.right ?? 0, bottom: padding.bottom ?? 0, left: padding.left ?? 0 }
}

export interface CameraZoomAnimationOptions extends CameraAnimationOptions {
  readonly anchor?: Point
}

export interface CameraAnimationOptions {
  readonly interpolator?: AnimationInterpolator
  readonly onFinished?: () => void
  readonly duration?: number
  /** Animates even when the user prefers reduced motion; by default such a user gets the end at once. */
  readonly ignoreReducedMotion?: boolean
}

export function createMinMaxZoomInterceptor(minZoom: number | undefined, maxZoom: number | undefined): ZoomInterceptor {
  return (data, currentZoom) => {
    let zoom = data.zoom * currentZoom
    if (minZoom != undefined && zoom < minZoom) {
      zoom = minZoom
    }
    if (maxZoom != undefined && zoom > maxZoom) {
      zoom = maxZoom
    }
    if (zoom === currentZoom) {
      return "ignore"
    }
    return {
      zoom: zoom / currentZoom,
      anchor: data.anchor,
    }
  }
}

