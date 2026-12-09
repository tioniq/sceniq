import { DisposableAction, DisposableStore, type Disposiq, type IDisposable } from "@tioniq/disposiq"
import { createConst, createVar, EventDispatcher, type EventObserver, isVariableOf, type Var, type VarOrVal, type Vary } from "@tioniq/eventiq"
import { createDprVar } from "./device/dpr"
import { RectBounds } from "./graphics/rect-bounds"
import { Point } from "./geo/point"
import { Size } from "./geo/size"
import { KeyboardObserver } from "./input/keyboard-observer"
import { createPointerActionEvent, type PointerActionEventType } from "./input/pointer-action-event"
import {
  type AddExternalElementOptions,
  type PointerObserveEvent,
  PointerObserver,
} from "./input/pointer-observer"
import type { Layer } from "./layer"
import { onRelayout, watchFontLoading } from "./layout-epoch"
import { Measurer } from "./measurer"
import { clearCanvas } from "./render-utils"
import { createCanvasElement } from "./utils/dom"
import { Surface } from "./surface"
import { defaultScheduler, type FrameScheduler } from "./update/scheduler"

export interface SceneOptions {
  /** The frame loop the scene draws on. Defaults to {@link defaultScheduler}, shared by every scene. */
  readonly scheduler?: FrameScheduler
  /**
   * The CSS `touch-action` set on the canvas. Default `"none"`, so touch drags and pinches reach the
   * scene instead of scrolling or zooming the page. Null leaves the canvas's own style alone.
   */
  readonly touchAction?: string | null
  /** Captures a pointer that goes down on the canvas, so a drag continues outside it. Default true. */
  readonly pointerCapture?: boolean
  /** Focuses the canvas when a pointer goes down on it, so it receives keys. Default true. */
  readonly focusOnPointerDown?: boolean
  /** How far (CSS pixels) a pointer may move between down and up and still click a view. Default 5. */
  readonly clickSlop?: number
  /** See {@link Scene.clickDelay}. Default 0: clicks are delivered at once. */
  readonly clickDelay?: number
  /**
   * The most device pixels the scene draws per CSS pixel, whatever the screen's ratio: a phone at 3×
   * capped at 2 holds less than half the bitmap memory, for pictures and fills that look the same. The
   * canvas is then stretched by the browser to the screen. A variable is followed. Default: no cap.
   * An export's scale (`toBlob`, `toDataURL`) multiplies the capped ratio.
   */
  readonly maxPixelRatio?: VarOrVal<number>
}

/** A second press this close (CSS pixels) to a held click makes a double-click. */
const DOUBLE_CLICK_DISTANCE = 24

/**
 * The root of a drawing: owns a DOM `<canvas>`, keeps its bitmap matched to its CSS size and the
 * device pixel ratio, observes its pointer and keyboard input, and composites its {@link Surface}s
 * whenever one of them changed.
 *
 * Constructing a scene attaches listeners to the canvas, the window and `document.fonts`;
 * {@link dispose} removes them all.
 */
export class Scene implements IDisposable {
  private readonly _disposables = new DisposableStore()
  private readonly _surfaces: SurfaceData[] = []
  private readonly _measurer: Measurer
  private readonly _keyboardObserver: KeyboardObserver
  private readonly _pointerObserver: PointerObserver
  private readonly _scheduler: FrameScheduler
  private readonly _dpr: Var<number>
  /** Multiplies the device pixel ratio while an export draws the scene larger. */
  private readonly _exportScale: Vary<number> = createVar(1)
  private readonly _onFrame = new EventDispatcher<FrameInfo>()
  private _frame = 0
  /** Something changed since the last composite; a clean scene draws nothing in a frame. */
  private _dirty = true
  private readonly _size: Var<Size>
  private readonly _focusOnPointerDown: boolean
  private _activeEventCursor: string | null = null
  private _defaultCursor: string
  /** Set while more than one pointer is down: a gesture, not a press, so views get no input. */
  private _gesture = false
  private readonly _clickSlop: number
  private _clickDelay: number
  /** A click held back by clickDelay, waiting to see whether a second press makes a double-click. */
  private _pendingClick: { dispatch: () => void; position: Point; timer: ReturnType<typeof setTimeout> } | null = null
  /** Where the current press went down (CSS pixels), for the click it may make. */
  private _pressPosition: Point = Point.zero
  /** The current press is the second of a double-click: its click is dropped. */
  private _swallowClick = false
  /** How many holds of {@link holdHover} are in force. */
  private _hoverHolds = 0
  /** The last pointer move held back from views, delivered when the hold ends. */
  private _heldMove: PointerObserveEvent | null = null
  /** The press under a hold moved past the click slop and was taken from its view. */
  private _pressTaken = false
  /** Logs what every frame drew to the console. */
  debug = false

  constructor(
    private readonly _context: CanvasRenderingContext2D,
    options?: SceneOptions,
  ) {
    const canvas = _context.canvas
    this._scheduler = options?.scheduler ?? defaultScheduler
    this._focusOnPointerDown = options?.focusOnPointerDown ?? true
    this._clickSlop = options?.clickSlop ?? 5
    this._clickDelay = options?.clickDelay ?? 0
    this._defaultCursor = canvas.style.cursor
    const touchAction = options?.touchAction === undefined ? "none" : options.touchAction
    if (touchAction !== null) {
      canvas.style.touchAction = touchAction
    }
    this._keyboardObserver = new KeyboardObserver(canvas)
    this._disposables.add(this._keyboardObserver)
    this._measurer = new Measurer(canvas, {
      enableResizeObserver: true,
    })
    this._disposables.add(this._measurer)
    const dprVar = createDprVar()
    this._disposables.add(dprVar.changeSubscription)
    const cap = options?.maxPixelRatio
    const screenRatio: Var<number> =
      cap === undefined
        ? dprVar.variable
        : dprVar.variable.with(isVariableOf<number>(cap) ? cap : createConst(cap)).map(([dpr, most]) => (most > 0 ? Math.min(dpr, most) : dpr))
    // Everything that follows the DPR (canvas size, cameras, screen-fixed layers) follows an export's
    // scale too, so an export draws the same picture with more pixels.
    this._dpr = screenRatio.with(this._exportScale).map(([dpr, scale]) => dpr * scale)
    // Whole device pixels, rounded once: the canvas, the surfaces over the whole scene and the
    // composite all use this size, so at 125% or 150% nothing is resampled by a fraction of a pixel.
    this._size = this._measurer.size
      .with(this._measurer.deviceSize, screenRatio, this._exportScale)
      .map(([css, device, dpr, exportScale]) => bitmapSize(css, device, dpr, exportScale))
    this._size
      .subscribe(size => {
        canvas.width = size.width
        canvas.height = size.height
        // Surfaces over the whole scene follow before the frame is drawn, so a resize never paints
        // the old surfaces into the new canvas.
        const bounds = new RectBounds(0, 0, size.width, size.height)
        this._dirty = true
        for (const data of this._surfaces) {
          if (data.fillsScene) {
            data.bounds = bounds
            data.surface.size = size
          }
        }
        this._draw()
      })
      .disposeWith(this._disposables)
    this._measurer.size.subscribeSilent(() => this.redraw()).disposeWith(this._disposables)
    this._pointerObserver = new PointerObserver(canvas, { capture: options?.pointerCapture ?? true })
    this._disposables.add(this._pointerObserver)
    this._initPointerEvents()
    this._disposables.add(watchFontLoading())
    // A font that finished loading changes text sizes: every layer lays out and paints again.
    onRelayout
      .subscribe(() => {
        for (const data of this._surfaces) {
          data.surface.invalidateLayers()
        }
        this.redraw()
      })
      .disposeWith(this._disposables)
    // Drawn after the frame's updates and animations, so it shows what they set.
    this._scheduler.onDraw.subscribe(() => this._draw()).disposeWith(this._disposables)
  }

  /** The canvas's size in device pixels. */
  get size(): Var<Size> {
    return this._size
  }

  get dpr(): Var<number> {
    return this._dpr
  }

  get scheduler(): FrameScheduler {
    return this._scheduler
  }

  /**
   * Raised after every frame the scene draws, with what it drew and how long it took: for a frame
   * counter, a stats overlay (see {@link FrameStatsMonitor}) or a performance test. Not raised for frames
   * in which nothing changed, because none are drawn.
   */
  get onFrame(): EventObserver<FrameInfo> {
    return this._onFrame
  }

  /**
   * The scene as a picture: drawn again at `scale` times its pixels (default 1: as on screen, device
   * pixel ratio included), then encoded. Views see a larger device pixel ratio while it draws, so text,
   * strokes and cached bitmaps are sharp at the larger size. The canvas on the page is put back before
   * this returns, so nothing flickers. Images still loading are drawn as they are at that moment.
   */
  toBlob(options?: SceneExportOptions): Promise<Blob> {
    const copy = this._renderCopy(options)
    return new Promise((resolve, reject) => {
      copy.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error("The canvas could not be encoded"))),
        options?.type ?? "image/png",
        options?.quality,
      )
    })
  }

  /** The scene as a data URL; see {@link toBlob}. */
  toDataURL(options?: SceneExportOptions): string {
    return this._renderCopy(options).toDataURL(options?.type ?? "image/png", options?.quality)
  }

  /** Draws the scene at an export scale into a new canvas and puts the page's canvas back. */
  private _renderCopy(options?: SceneExportOptions): HTMLCanvasElement {
    this._disposables.throwIfDisposed()
    const canvas = this._context.canvas
    const requested = options?.scale ?? 1
    if (!(requested > 0) || !Number.isFinite(requested)) {
      throw new RangeError(`Export scale must be a positive number, not ${requested}`)
    }
    // Browsers refuse canvases much past 16k on a side or 268 megapixels: shrink the scale to fit.
    const width = Math.max(1, canvas.width)
    const height = Math.max(1, canvas.height)
    const scale = Math.min(requested, MAX_EXPORT_SIDE / width, MAX_EXPORT_SIDE / height, Math.sqrt(MAX_EXPORT_PIXELS / (width * height)))
    const copy = createCanvasElement()
    try {
      // The canvas follows the scale first and the surfaces after it, so draw once everything has.
      this._exportScale.value = scale
      this._dirty = true
      this._draw()
      copy.width = canvas.width
      copy.height = canvas.height
      const context = copy.getContext("2d")
      if (!context) {
        throw new Error("No 2D context for the export canvas")
      }
      if (options?.background) {
        context.fillStyle = options.background
        context.fillRect(0, 0, copy.width, copy.height)
      }
      context.drawImage(canvas, 0, 0)
    } finally {
      this._exportScale.value = 1
    }
    return copy
  }

  get container(): HTMLCanvasElement {
    return this._context.canvas
  }

  get surfaces(): ReadonlyArray<Surface> {
    return this._surfaces.map(data => data.surface)
  }

  get keyboardObserver(): KeyboardObserver {
    return this._keyboardObserver
  }

  get pointerObserver(): PointerObserver {
    return this._pointerObserver
  }

  /** The cursor shown when no view under the pointer asks for one. */
  get cursor(): string {
    return this._defaultCursor
  }

  set cursor(value: string) {
    if (this._defaultCursor === value) {
      return
    }
    this._defaultCursor = value
    if (this._activeEventCursor !== null) {
      return
    }
    this._context.canvas.style.cursor = value
  }

  /** Creates a surface that follows this scene's DPR and scheduler, and adds it. */
  createSurface(options?: SurfaceCreateOptions): Surface {
    this._disposables.throwIfDisposed()
    const surface = new Surface({
      name: options?.name,
      dpr: this._dpr,
      scheduler: this._scheduler,
    })
    this._disposables.add(surface)
    this.addSurface(surface, options?.order, options?.rect)
    return surface
  }

  removeSurface(surface: Surface): void {
    if (this._disposables.disposed) {
      return
    }
    const index = this._surfaces.findIndex(data => data.surface === surface)
    if (index >= 0) {
      const data = this._surfaces[index]
      data.subscriptions.dispose()
      this._surfaces.splice(index, 1)
    }
    this._disposables.remove(surface)
    surface.detachFromScene(this)
    this.redraw()
  }

  /**
   * Where a surface lies in the scene, in device pixels; null when it is not in this scene. Input
   * controllers use it to map pointer positions into the surface.
   */
  surfaceBounds(surface: Surface): RectBounds | null {
    const data = this._surfaces.find(data => data.surface === surface)
    return data ? data.bounds : null
  }

  /**
   * Adds a surface, placed at `rect` in device pixels (following it when it is a variable), or over
   * the whole scene when `rect` is not given.
   */
  addSurface(surface: Surface, order?: number, rect?: VarOrVal<RectBounds>): void {
    if (surface.disposed) {
      throw new Error("Surface is disposed")
    }
    const data: SurfaceData = {
      surface,
      order: order || 0,
      subscriptions: new DisposableStore(),
      bounds: RectBounds.zero,
      fillsScene: !rect,
    }
    this._surfaces.push(data)
    if (rect) {
      if (isVariableOf<RectBounds>(rect)) {
        rect
          .subscribe(bounds => {
            data.bounds = bounds
            surface.size = bounds.size
            this.redraw()
          })
          .disposeWith(data.subscriptions)
      } else {
        data.bounds = rect
        surface.size = rect.size
      }
    } else {
      const size = this._size.value
      data.bounds = new RectBounds(0, 0, size.width, size.height)
      surface.size = size
    }
    surface.onInvalidate.subscribe(() => this.redraw()).disposeWith(data.subscriptions)
    surface.onDispose
      .subscribe(() => {
        const index = this._surfaces.indexOf(data)
        if (index >= 0) {
          this._surfaces.splice(index, 1)
          data.subscriptions.dispose()
        }
      })
      .disposeWith(data.subscriptions)
    this._surfaces.sort((a, b) => a.order - b.order)
    this.redraw()
    surface.attachToScene(this)
  }

  /**
   * Milliseconds a view's click is held back to tell it from a double-click: a second press near it
   * within that time makes a double-click, and neither click reaches the views. 0 (the default)
   * delivers clicks at once. `attachZoomPan` with `doubleClickZoom` sets it, so a double-click zooms
   * without also clicking what is under the pointer twice.
   */
  get clickDelay(): number {
    return this._clickDelay
  }

  set clickDelay(value: number) {
    this._clickDelay = Math.max(0, value)
    if (this._clickDelay === 0) {
      this._flushPendingClick()
    }
  }

  /** Delivers a click at once, or holds it back for clickDelay. */
  private _deliverClick(dispatch: () => void): void {
    if (this._swallowClick) {
      this._swallowClick = false
      return
    }
    if (this._clickDelay <= 0) {
      dispatch()
      return
    }
    this._flushPendingClick()
    const timer = setTimeout(() => {
      if (this._pendingClick?.timer === timer) {
        this._pendingClick = null
        dispatch()
      }
    }, this._clickDelay)
    this._pendingClick = { dispatch, position: this._pressPosition, timer }
  }

  /** Delivers a held click now (a press elsewhere means it was a single click). */
  private _flushPendingClick(): void {
    const pending = this._pendingClick
    if (!pending) {
      return
    }
    this._pendingClick = null
    clearTimeout(pending.timer)
    pending.dispatch()
  }

  /** A press begins: if it is the second of a double-click, the held click and its own are dropped. */
  private _onPress(position: Point): void {
    this._pressPosition = position
    this._swallowClick = false
    this._pressTaken = false
    const pending = this._pendingClick
    if (!pending) {
      return
    }
    if (pending.position.distance(position) <= DOUBLE_CLICK_DISTANCE) {
      this._pendingClick = null
      clearTimeout(pending.timer)
      this._swallowClick = true
      return
    }
    this._flushPendingClick()
  }

  /** How far (CSS pixels) a pointer may move between down and up and still click a view. */
  get clickSlop(): number {
    return this._clickSlop
  }

  /**
   * Keeps views' hover where it is until the result is disposed: pointer moves do not reach views, so
   * what the pointer passes over does not light up or change the cursor, and nothing repaints for it.
   * Presses and releases still reach them; a press that moves farther than {@link clickSlop} is taken
   * from its view (it no longer shows `pressed` and does not click), and a release sets the hover from
   * where the pointer ended. When the last hold ends without a release, the pointer's last position
   * sets it.
   *
   * `attachZoomPan` holds it while a drag pans the camera (its `holdHover` option), so the item under the
   * pointer stays highlighted instead of the highlight running across everything the drag passes.
   */
  holdHover(): Disposiq {
    this._hoverHolds++
    let released = false
    return new DisposableAction(() => {
      if (released) {
        return
      }
      released = true
      this._hoverHolds--
      if (this._hoverHolds > 0) {
        return
      }
      this._pressTaken = false
      const held = this._heldMove
      this._heldMove = null
      if (held && !this._gesture && !this._disposables.disposed) {
        this._emitPointer?.("move", held)
      }
    })
  }

  /**
   * Requests a frame in which the scene composites its surfaces again; surfaces that did not change
   * are composited from their last bitmap. A scene nothing changed in draws nothing in a frame, even
   * when other scenes on the same scheduler do.
   */
  redraw(): void {
    this._dirty = true
    this._scheduler.scheduleUpdate()
  }

  /**
   * Draws the frame now instead of in the next animation frame, if anything changed since the last one.
   * For a host that moves its own DOM over the canvas in its own frame (markers, an SVG overlay) and
   * needs the canvas to change in the same frame; a scene left alone draws on the scheduler as usual.
   */
  drawNow(): void {
    this._draw()
  }

  addExternalPointerElement(element: HTMLElement, options?: AddExternalElementOptions): Disposiq {
    return this._pointerObserver.addExternalElement(element, options)
  }

  simulateMouseLeave(): void {
    this._pointerObserver.simulateMouseLeave()
  }

  dispose(): void {
    if (this._disposables.disposed) {
      return
    }
    for (const data of this._surfaces) {
      data.subscriptions.dispose()
    }
    this._surfaces.length = 0
    if (this._pendingClick) {
      clearTimeout(this._pendingClick.timer)
      this._pendingClick = null
    }
    this._disposables.dispose()
  }

  private _draw(): void {
    if (this._disposables.disposed) {
      return
    }
    if (!this._dirty) {
      return
    }
    const context = this._context
    const canvas = context.canvas
    if (canvas.width === 0 || canvas.height === 0) {
      return
    }
    this._dirty = false
    const drawContext: SceneDrawContext = {
      scene: this,
      debug: this.debug,
      startTime: performance.now(),
      endTime: 0,
      surfaceDrawStates: [],
    }
    clearCanvas(context)
    for (const data of this._surfaces) {
      const image = data.surface.draw(drawContext)
      const bounds = data.bounds
      if (bounds.size.isZero) {
        continue
      }
      context.drawImage(image, bounds.x, bounds.y, bounds.width, bounds.height)
    }
    drawContext.endTime = performance.now()
    this._frame++
    if (drawContext.debug) {
      console.debug(describeDrawState(drawContext))
    }
    if (this._onFrame.hasSubscriptions) {
      this._onFrame.dispatch(toFrameInfo(drawContext, this._frame))
    }
  }

  /** Sends a pointer event to the surfaces' views; set up with the pointer events. */
  private _emitPointer: ((type: PointerActionEventType, e: PointerObserveEvent) => void) | null = null

  private _initPointerEvents() {
    const deliverClick = (dispatch: () => void) => this._deliverClick(dispatch)
    const emit = (type: PointerActionEventType, e: PointerObserveEvent) => {
      const dpr = this._dpr.value
      const viewportPosition = e.viewportPosition.multiply(dpr)
      const event = createPointerActionEvent({
        context: this._context,
        type: type,
        observeEvent: e,
        viewportPosition: viewportPosition,
        clickSlop: this._clickSlop * dpr,
        deliverClick,
      })
      let handled = false
      for (let i = this._surfaces.length - 1; i >= 0; i--) {
        const data = this._surfaces[i]
        if (handled || (event.type !== "leave" && !data.bounds.contains(viewportPosition))) {
          // Not under the pointer, or under a surface that took it: whatever it hovered, it lets go.
          data.surface.handlePointerAction(event.with({ type: "leave" }))
          continue
        }
        const surfaceEvent = event.with({
          viewportPosition: viewportPosition.subtract(data.bounds.topLeft),
        })
        if (data.surface.handlePointerAction(surfaceEvent)) {
          handled = true
        }
      }
      if (event.cursor != null) {
        if (this._activeEventCursor === event.cursor) {
          return
        }
        this._activeEventCursor = event.cursor
        this._context.canvas.style.cursor = event.cursor
        return
      }
      if (this._activeEventCursor === null) {
        return
      }
      this._activeEventCursor = null
      this._context.canvas.style.cursor = this._defaultCursor
    }

    this._emitPointer = emit
    /** Holds a move back from views while their hover is held; taking the press once it went far enough. */
    const holdMove = (e: PointerObserveEvent): boolean => {
      if (this._hoverHolds === 0) {
        return false
      }
      this._heldMove = e
      if (!this._pressTaken && observer.activePointers.size > 0 && e.viewportPosition.distance(this._pressPosition) > this._clickSlop) {
        this._pressTaken = true
        for (const data of this._surfaces) {
          data.surface.cancelPress()
        }
      }
      return true
    }

    const observer = this._pointerObserver
    // Views see one pointer: the primary one. A second pointer going down starts a gesture (a pinch),
    // which cancels any press in progress; views get input again once every pointer is up.
    const forViews = (e: PointerObserveEvent) => e.isPrimary && !this._gesture
    const endGesture = () => {
      if (observer.activePointers.size === 0) {
        this._gesture = false
      }
    }
    this._disposables.add(
      observer.onPointerEnter.subscribe(e => {
        if (forViews(e) && !holdMove(e)) {
          emit("enter", e)
        }
      }),
      observer.onPointerMove.subscribe(e => {
        if (forViews(e) && !holdMove(e)) {
          emit("move", e)
        }
      }),
      observer.onPointerDown.subscribe(e => {
        if (this._focusOnPointerDown) {
          this.container.focus({ preventScroll: true })
        }
        if (observer.activePointers.size > 1) {
          if (!this._gesture) {
            this._gesture = true
            emit("leave", e)
          }
          return
        }
        if (forViews(e)) {
          this._onPress(e.viewportPosition)
          emit("down", e)
        }
      }),
      observer.onPointerUp.subscribe(e => {
        if (forViews(e)) {
          // The release sets the hover from where the pointer is now, held or not.
          this._heldMove = null
          emit("up", e)
        }
        endGesture()
      }),
      observer.onPointerCancel.subscribe(e => {
        if (!this._gesture) {
          this._heldMove = null
          emit("leave", e)
        }
        endGesture()
      }),
      observer.onPointerLeave.subscribe(e => {
        if (e.isPrimary) {
          this._heldMove = null
          emit("leave", e)
        }
      }),
    )
  }
}

/**
 * The canvas bitmap's size: the content box in device pixels as the browser lays it out when it says
 * (`devicePixelContentBoxSize`, exact at any zoom), else the CSS size times the ratio, rounded down;
 * an export scales either.
 */
function bitmapSize(css: Size, device: Size | null, dpr: number, exportScale: number): Size {
  // The device size lags a ratio change by a frame; one that disagrees with the ratio is not used.
  if (device && Math.abs(device.width - css.width * dpr) < 2 && Math.abs(device.height - css.height * dpr) < 2) {
    return new Size(Math.floor(device.width * exportScale), Math.floor(device.height * exportScale))
  }
  const scale = dpr * exportScale
  return new Size(Math.floor(css.width * scale), Math.floor(css.height * scale))
}

const MAX_EXPORT_SIDE = 16384
const MAX_EXPORT_PIXELS = 268_000_000

export interface SceneExportOptions {
  /** How many times the scene's pixels to draw. Default 1. Reduced if the browser could not hold it. */
  readonly scale?: number
  /** The image type, `"image/png"` (default), `"image/jpeg"` or `"image/webp"`. */
  readonly type?: string
  /** For JPEG and WebP: 0 to 1. */
  readonly quality?: number
  /** A colour filled under the scene; by default what the scene leaves clear stays transparent. */
  readonly background?: string
}

/** What one frame drew. */
export interface FrameInfo {
  /** Counts the frames the scene drew, from 1. */
  readonly frame: number
  /** When the frame started, from `performance.now()`. */
  readonly startTime: number
  /** How long the scene took to draw, in milliseconds. */
  readonly time: number
  readonly surfaces: readonly FrameSurfaceInfo[]
  /** The names of the layers drawn again in this frame (the others reused their bitmaps). */
  readonly redrawnLayers: readonly string[]
}

export interface FrameSurfaceInfo {
  readonly name: string
  /** False when the surface reused its last bitmap. */
  readonly drawn: boolean
  readonly time: number
  readonly layers: readonly FrameLayerInfo[]
}

export interface FrameLayerInfo {
  readonly name: string
  /** False when the layer reused its last bitmap. */
  readonly drawn: boolean
  readonly time: number
  readonly components: number
}

function toFrameInfo(drawContext: SceneDrawContext, frame: number): FrameInfo {
  const redrawnLayers: string[] = []
  const surfaces = drawContext.surfaceDrawStates.map(surface => ({
    name: surface.surface.name,
    drawn: surface.type === "draw",
    time: surface.time,
    layers: surface.layerDrawStates.map(layer => {
      const drawn = layer.type === "draw"
      if (drawn) redrawnLayers.push(layer.layer.name)
      return { name: layer.layer.name, drawn, time: layer.time, components: layer.totalComponents }
    }),
  }))
  return { frame, startTime: drawContext.startTime, time: drawContext.endTime - drawContext.startTime, surfaces, redrawnLayers }
}

/** Describes what a frame drew, for logging. */
function describeDrawState(drawContext: SceneDrawContext): string {
  const time = drawContext.endTime - drawContext.startTime
  const states = drawContext.surfaceDrawStates
  const drawn = states.filter(state => state.type !== "skip")
  let str = `Scene ${time.toFixed(3)}ms, ${drawn.length}/${states.length} surfaces drawn`
  for (const state of drawn) {
    const layersDrawn = state.layerDrawStates.filter(layer => layer.type !== "skip")
    str += `\nSurface ${state.surface.name} ${state.time.toFixed(3)}ms, ${layersDrawn.length}/${state.layerDrawStates.length} layers drawn`
    for (const layer of layersDrawn) {
      str += `\n\tLayer ${layer.layer.name} ${layer.time.toFixed(3)}ms, ${layer.drewComponents}/${layer.totalComponents} components drawn`
    }
  }
  return str
}

export interface SurfaceCreateOptions {
  order?: number
  name?: string
  /** Where the surface lies in the scene, in device pixels. Defaults to the whole scene. */
  rect?: VarOrVal<RectBounds>
}

/** @internal What one frame drew; passed down the draw calls. */
export interface SceneDrawContext {
  scene: Scene
  debug: boolean
  startTime: number
  endTime: number
  surfaceDrawStates: SurfaceDrawState[]
}

/** @internal */
export interface SurfaceDrawState {
  surface: Surface
  scene: Scene
  time: number
  type: "draw" | "skip"
  layerDrawStates: LayerDrawState[]
}

/** @internal */
export interface LayerDrawState {
  layer: Layer
  checkTime: number
  time: number
  type: "draw" | "skip"
  totalComponents: number
  drewComponents: number
}

interface SurfaceData {
  readonly surface: Surface
  readonly order: number
  readonly subscriptions: DisposableStore
  bounds: RectBounds
  /** Placed over the whole scene: resized with it. */
  readonly fillsScene: boolean
}
