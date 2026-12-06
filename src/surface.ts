import { DisposableStore, type Disposiq, type IDisposable } from "@tioniq/disposiq"
import {
  createConstVar,
  EventDispatcher,
  type EventObserver,
  isVariableOf,
  type Var,
  type VarOrVal,
  Vary,
} from "@tioniq/eventiq"
import { type AnimationInterpolator, animationInterpolators } from "./animation/interpolator"
import { Camera } from "./camera"
import { setCanvasPixelRatio } from "./device/canvas-ratio"
import { Point } from "./geo/point"
import type { RectBounds } from "./graphics/rect-bounds"
import { Size } from "./geo/size"
import type { KeyboardObserver } from "./input/keyboard-observer"
import type { PointerActionEvent } from "./input/pointer-action-event"
import { Layer, type LayerOptions } from "./layer"
import { clearCanvas } from "./render-utils"
import type { Scene, SceneDrawContext, SurfaceDrawState } from "./scene"
import { defaultScheduler, type FrameScheduler } from "./update/scheduler"
import { createCanvasElement } from "./utils/dom"
import { View } from "./view"
import { shareZoomLevels, type ZoomLevels } from "./zoom-level-view"

let surfaceCounter = 0

export interface SurfaceOptions {
  name?: string
  /** Device pixels per CSS pixel; a scene passes its own. */
  dpr?: VarOrVal<number>
  /** The frame loop this surface's animations run on. Defaults to {@link defaultScheduler}. */
  scheduler?: FrameScheduler
}

export interface CreateLayerOptions extends LayerOptions {
  /** Whether the layer follows the surface's camera (default) or stays fixed in screen space. */
  attachCamera?: boolean
  name?: string
  /**
   * Shifts the layer's content by this much, in CSS pixels, before the camera (if any): content at
   * `(x, y)` is drawn at `(x - scroll.x, y - scroll.y)` on the surface. Pointer positions follow, so hit
   * testing keeps working. With `clip`, this makes a scrolled region under a fixed header: a variable
   * here, eased with `chase`, scrolls it. Default no shift.
   */
  scroll?: VarOrVal<Point>
}

/**
 * An offscreen drawing area placed in a {@link Scene}, with its own {@link Camera} and ordered
 * {@link Layer}s. A scene composites its surfaces every frame; a surface whose layers did not change is
 * not redrawn.
 *
 * Every layer is a full-resolution offscreen bitmap, so memory grows with the number of layers.
 */
export class Surface implements IDisposable {
  private readonly _disposables = new DisposableStore()
  private readonly _layers: LayerData[] = []
  private readonly _parentScenes: Scene[] = []
  private readonly _onInvalidate = new EventDispatcher()
  private readonly _onDispose = new EventDispatcher()
  private readonly _onDraw = new EventDispatcher()
  private readonly _cursorPosition = new Vary<Point>(Point.zero, (p1, p2) => p1.equals(p2))
  private readonly _context: CanvasRenderingContext2D
  private readonly _camera: Camera
  private readonly _size: Vary<Size>
  private readonly _dpr: Var<number>
  private readonly _name: string
  private readonly _scheduler: FrameScheduler
  /** Zoom-level picks shared by all of this surface's layers. */
  private readonly _zoomLevels: ZoomLevels = new Map()
  private _previousPointerTarget: View | null = null
  private _dirty = true

  constructor(options?: SurfaceOptions) {
    this._name = options?.name || `Surface${++surfaceCounter}`
    this._scheduler = options?.scheduler ?? defaultScheduler
    const canvas = createCanvasElement()
    const context = canvas.getContext("2d")
    if (!context) {
      throw new Error("Canvas 2D context is not available")
    }
    this._context = context
    const dpr = options?.dpr
    this._dpr = isVariableOf<number>(dpr) ? dpr : createConstVar(dpr || 1)
    setCanvasPixelRatio(canvas, this._dpr)
    this._camera = new Camera(context, {
      dpr: this._dpr,
      scheduler: this._scheduler,
    })
    this._disposables.add(this._camera)
    this._camera.onMatrixChanged.subscribe(() => this._redraw()).disposeWith(this._disposables)
    this._size = new Vary<Size>(new Size(canvas.width, canvas.height), (s1, s2) => s1.equals(s2))
  }

  get name(): string {
    return this._name
  }

  get context(): CanvasRenderingContext2D {
    return this._context
  }

  get camera(): Camera {
    return this._camera
  }

  get scheduler(): FrameScheduler {
    return this._scheduler
  }

  get dpr(): Var<number> {
    return this._dpr
  }

  get size(): Var<Size> {
    return this._size
  }

  /** Sets the size in device pixels, rounded down to whole pixels as a canvas is. */
  set size(value: Size) {
    const width = Math.max(0, Math.floor(value.width))
    const height = Math.max(0, Math.floor(value.height))
    const size = new Size(width, height)
    if (this._size.value.equals(size)) {
      return
    }
    // Setting a canvas's size clears it, even to the same size: only a real change does.
    const canvas = this._context.canvas
    canvas.width = width
    canvas.height = height
    this._size.value = size
    this._redraw()
  }

  get layers(): ReadonlyArray<Layer> {
    return this._layers.map(data => data.layer)
  }

  /**
   * How far a point of the scene is from the middle of what this surface shows, in half-diagonals of
   * the surface: 0 at the middle, 1 at a corner, more off screen.
   */
  viewDistance(x: number, y: number): number {
    const canvas = this._context.canvas
    const halfWidth = canvas.width / 2
    const halfHeight = canvas.height / 2
    const halfDiagonal = Math.hypot(halfWidth, halfHeight)
    if (halfDiagonal === 0) {
      return Infinity
    }
    const m = this._camera.matrix
    const px = m.a * x + m.c * y + m.e
    const py = m.b * x + m.d * y + m.f
    return Math.hypot(px - halfWidth, py - halfHeight) / halfDiagonal
  }

  get disposed(): boolean {
    return this._disposables.disposed
  }

  get onInvalidate(): EventObserver {
    return this._onInvalidate
  }

  /** Raised after every redraw of this surface. */
  get onDraw(): EventObserver {
    return this._onDraw
  }

  get onDispose(): EventObserver {
    return this._onDispose
  }

  /** The last pointer position over this surface, in world coordinates. */
  get cursorPosition(): Var<Point> {
    return this._cursorPosition
  }

  get keyboardObserver(): KeyboardObserver {
    if (this._parentScenes.length === 0) {
      throw new Error("Surface has no parent scene")
    }
    return this._parentScenes[0].keyboardObserver
  }

  createLayer(order?: number, options?: CreateLayerOptions): Layer {
    this._disposables.throwIfDisposed()
    const canvas = createCanvasElement()
    const context = canvas.getContext("2d")
    if (!context) {
      throw new Error("Canvas 2D context is not available")
    }
    const layerName = options?.name || `Layer${this._layers.length}`
    const layer = new Layer(this, context, layerName, {
      skipOffscreenLayout: options?.skipOffscreenLayout,
      bitmap: options?.bitmap,
      clip: options?.clip,
    })
    shareZoomLevels(canvas, this._zoomLevels)
    setCanvasPixelRatio(canvas, this._dpr)
    const layerData: LayerData = {
      layer: layer,
      canvas: canvas,
      context: context,
      order: order || 0,
      subscriptions: new DisposableStore(),
    }
    layer.onInvalidate.subscribe(() => this._redraw()).disposeWith(layerData.subscriptions)
    this._size
      .subscribe(size => {
        canvas.width = size.width
        canvas.height = size.height
        layer.invalidateForce()
      })
      .disposeWith(layerData.subscriptions)
    const scroll = options?.scroll
    const attachCamera = options?.attachCamera ?? true
    // A canvas resize resets its transform, so it is set again after every resize.
    const applyTransform = () => {
      const offset = isVariableOf<Point>(scroll) ? scroll.value : scroll
      const dpr = this._dpr.value
      // The scroll offset goes in front of the layer's own transform, in device pixels.
      const dx = offset ? -offset.x * dpr : 0
      const dy = offset ? -offset.y * dpr : 0
      if (attachCamera) {
        const m = this._camera.matrix
        if (dx === 0 && dy === 0) {
          context.setTransform(m)
        } else {
          context.setTransform(m.a, m.b, m.c, m.d, m.e + dx, m.f + dy)
        }
      } else {
        context.setTransform(dpr, 0, 0, dpr, dx, dy)
      }
    }
    if (attachCamera) {
      this._camera.onMatrixChanged.subscribe(applyTransform).disposeWith(layerData.subscriptions)
      applyTransform()
    } else {
      this._dpr.subscribe(applyTransform).disposeWith(layerData.subscriptions)
    }
    this._size.subscribeSilent(applyTransform).disposeWith(layerData.subscriptions)
    if (isVariableOf<Point>(scroll)) {
      scroll
        .subscribeSilent(() => {
          applyTransform()
          layer.invalidateForce()
        })
        .disposeWith(layerData.subscriptions)
    }
    const clip = options?.clip
    if (isVariableOf<RectBounds | null>(clip)) {
      clip.subscribeSilent(() => layer.invalidateForce()).disposeWith(layerData.subscriptions)
    }
    this._layers.push(layerData)
    this._layers.sort((a, b) => a.order - b.order)
    this._redraw()
    return layer
  }

  /** Removes a layer created by {@link createLayer} and disposes it (see {@link Layer.dispose}). */
  removeLayer(layer: Layer): void {
    const index = this._layers.findIndex(data => data.layer === layer)
    if (index < 0) {
      return
    }
    const [data] = this._layers.splice(index, 1)
    data.subscriptions.dispose()
    layer.dispose()
    this._redraw()
  }

  /** Makes every layer lay out and paint again on the next frame, as after a font finished loading. */
  invalidateLayers(): void {
    for (const data of this._layers) {
      data.layer.invalidateForce()
    }
  }

  /** @internal Called by the scene each frame. */
  draw(sceneDrawContext: SceneDrawContext): CanvasImageSource {
    const context = this._context
    const canvas = context.canvas
    if (canvas.width === 0 || canvas.height === 0) {
      return canvas
    }
    const drawState: SurfaceDrawState = {
      surface: this,
      scene: sceneDrawContext.scene,
      time: 0,
      type: "draw",
      layerDrawStates: [],
    }
    sceneDrawContext.surfaceDrawStates.push(drawState)
    if (!this._dirty) {
      drawState.type = "skip"
      return canvas
    }
    const startTime = performance.now()
    this._dirty = false
    clearCanvas(context)
    const layers: LayerData[] = this._layers
    for (let i = 0; i < layers.length; i++) {
      layers[i].layer.draw(drawState, context)
    }
    this._onDraw.dispatch()
    drawState.time = performance.now() - startTime
    return canvas
  }

  /** @internal Called by the scene with pointer input over this surface. */
  handlePointerAction(action: PointerActionEvent): boolean {
    if (action.type === "leave") {
      if (this._previousPointerTarget !== null) {
        this._previousPointerTarget.handleMouseLeave()
        this._previousPointerTarget = null
      }
      return false
    }
    const originalPoint = new DOMPoint(action.viewportPosition.x, action.viewportPosition.y)
    const point = this._camera.inverseMatrix.transformPoint(originalPoint)
    this._cursorPosition.value = new Point(point.x, point.y)
    const layers = this._layers
    let handled = false
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i]
      const transformedAction = action.with({
        context: layer.context,
      })
      if (layer.layer.handleMouseAction(transformedAction)) {
        handled = true
        break
      }
    }
    const newTarget = action.target
    if (this._previousPointerTarget !== null && newTarget !== this._previousPointerTarget) {
      this._previousPointerTarget.handleMouseLeave()
    }
    if (newTarget instanceof View) {
      this._previousPointerTarget = newTarget
    } else {
      this._previousPointerTarget = null
    }
    return handled
  }

  /** @internal Called by the scene when a gesture takes over a press: the pressed view lets go of it. */
  cancelPress(): void {
    this._previousPointerTarget?.cancelPress()
  }

  /**
   * Calls `callback` every frame with the eased progress from 0 to 1, for `time` milliseconds
   * (default 1000). Disposing the result stops it early.
   */
  animate(
    callback: (progress: number) => void,
    optionsOrTime?:
      | number
      | {
          time?: number
          interpolator?: AnimationInterpolator
          onFinished?: () => void
        },
  ): Disposiq {
    const options = typeof optionsOrTime === "number" ? { time: optionsOrTime } : optionsOrTime || {}
    const interpolator = options.interpolator ?? animationInterpolators.linear
    const animation = this._scheduler.animate(callback, {
      duration: options.time || 1000,
      interpolate: progress => interpolator.interpolate(progress),
      onFinished: options.onFinished,
    })
    const disposables = new DisposableStore()
    disposables.add(animation)
    return disposables
  }

  dispose(): void {
    if (this._disposables.disposed) {
      return
    }
    const layers = this._layers.splice(0)
    for (const data of layers) {
      data.subscriptions.dispose()
      data.layer.dispose()
    }
    this._previousPointerTarget = null
    this._disposables.dispose()
    const canvas = this._context.canvas
    canvas.width = 0
    canvas.height = 0
    this._onDispose.dispatch()
  }

  /** @internal */
  attachToScene(scene: Scene): void {
    this._parentScenes.push(scene)
  }

  /** @internal */
  detachFromScene(scene: Scene): void {
    const index = this._parentScenes.indexOf(scene)
    if (index >= 0) {
      this._parentScenes.splice(index, 1)
    }
  }

  private _redraw(): void {
    if (this._disposables.disposed) {
      return
    }
    if (this._dirty) {
      return
    }
    this._dirty = true
    this._onInvalidate.dispatch()
  }
}

interface LayerData {
  readonly layer: Layer
  readonly canvas: HTMLCanvasElement
  readonly context: CanvasRenderingContext2D
  readonly order: number
  readonly subscriptions: DisposableStore
}
