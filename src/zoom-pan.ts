import { DisposableStore, type IDisposable } from "@tioniq/disposiq"
import { animationInterpolators } from "./animation/interpolator"
import { isVariable, type VarOrVal } from "@tioniq/eventiq"
import { createBoundsPanInterceptor, createMinMaxZoomInterceptor } from "./camera"
import type { RectBounds } from "./graphics/rect-bounds"
import { Point } from "./geo/point"
import { pinchStep, wheelDeltaPixels, type WheelZoomOptions, wheelZoomFactor } from "./input/gestures"
import type { KeyboardObserveEvent } from "./input/keyboard-observer"
import type { PointerObserveEvent, WheelObserveEvent } from "./input/pointer-observer"
import type { Scene } from "./scene"
import type { Surface } from "./surface"

export type WheelAction = "pan" | "zoom" | "none"

export interface ZoomPanOptions {
  /** Whether dragging pans. Default true. */
  readonly pan?: boolean
  /**
   * Return false to leave a press to someone else (for example, a press on a draggable node). It gets
   * the pointer event (`viewportPosition` in CSS pixels from the canvas) and the pressed point in world
   * units, ready for hit-testing your own content:
   * `shouldPanStart: (_, world) => !nodes.some(node => node.bounds.contains(world))`.
   */
  readonly shouldPanStart?: (event: PointerObserveEvent, world: Point) => boolean
  /** What the plain wheel does. Default `"pan"` (Shift swaps the axes); `"zoom"` zooms about the pointer. */
  readonly wheel?: WheelAction
  /** What the wheel does with Ctrl or Meta held, which is also how browsers report trackpad pinches. Default `"zoom"`. */
  readonly ctrlWheel?: WheelAction
  /** Fine-tunes wheel zooming. */
  readonly wheelZoom?: WheelZoomOptions
  /** False leaves a wheel event to someone else, e.g. a minimap scrolled under the pointer. */
  readonly shouldHandleWheel?: (event: WheelObserveEvent) => boolean
  /** Whether two pointers pinch-zoom and pan. Default true. */
  readonly pinch?: boolean
  /** Whether `+`/`=` and `-`/`_` zoom in and out about the centre. Default true. */
  readonly keys?: boolean
  /** The smallest zoom the controls (and anything else zooming the camera) may reach. */
  readonly minZoom?: number
  /** The largest zoom the controls (and anything else zooming the camera) may reach. */
  readonly maxZoom?: number
  /**
   * Where the content is, in world units: the camera may not lose it. Drags, wheel pans, pinches,
   * glides, `flyTo`, `fitBounds` and `setMatrix` all stay within the limit, because it is a pan
   * interceptor on the camera (see `createBoundsPanInterceptor`). A variable is followed, and a resize
   * applies it again. Null: no limit.
   */
  readonly bounds?: VarOrVal<RectBounds | null>
  /**
   * With `bounds`: how many CSS pixels of the content stay on screen along each axis (all of it where it
   * is smaller). Default `Infinity`: the content stays wholly in view while it fits, and covers the
   * screen when it does not.
   */
  readonly keepInView?: number
  /**
   * Kinetic panning: a drag released while moving glides on and slows down. True for the defaults, or
   * `timeConstant` (ms for the speed to fall to about a third, default 325) and `minSpeed` (CSS pixels
   * per millisecond below which a release does not glide, default 0.1). Default off.
   */
  readonly inertia?: boolean | { readonly timeConstant?: number; readonly minSpeed?: number }
  /**
   * Double-click or double-tap zooms in about the pointer, animated; with Shift it zooms out. True for
   * a factor of 2, or `factor` and `duration` (ms, default 250). Default off.
   *
   * While it is on, the scene holds views' clicks back for a moment (see `Scene.clickDelay`) so that a
   * double-click only zooms and does not also click what is under the pointer twice. `suppressClicks:
   * false` delivers clicks at once instead.
   */
  readonly doubleClickZoom?:
    | boolean
    | { readonly factor?: number; readonly duration?: number; readonly suppressClicks?: boolean }
  /**
   * Keeps views' hover where it was while a drag pans (see `Scene.holdHover`): the item under the
   * pointer stays highlighted instead of the highlight running across everything the drag passes, and
   * the release sets it from where the pointer ended. Default true.
   */
  readonly holdHover?: boolean
  /** The clock, in milliseconds. Default `performance.now`; tests pass their own. */
  readonly now?: () => number
}

/** A release this long after the last move does not glide: the pointer had stopped. */
const INERTIA_STALE_MS = 60
/** How far back the release speed is measured. */
const INERTIA_WINDOW_MS = 100
/** Two taps this close in time (ms) and space (CSS pixels) are a double tap. */
const DOUBLE_TAP_MS = 350
const DOUBLE_TAP_DISTANCE = 24
/** A press that moves less than this (CSS pixels) and ends within TAP_MS is a tap. */
const TAP_SLOP = 8
const TAP_MS = 400

/** The surfaces of each scene that a zoom-pan controller drives, so overlapping ones share input. */
const controlled = new WeakMap<Scene, Set<Surface>>()

/**
 * Wires a scene's input to pan and zoom a surface's camera: drag to pan (continuing outside the
 * canvas, thanks to pointer capture), two-finger pinch to zoom and pan, the wheel to pan or zoom, and
 * the `+`/`-` keys; optionally kinetic panning (`inertia`) and double-click zoom (`doubleClickZoom`).
 * The wheel and keys are marked handled (`preventDefault`) only when they act. Touching the view stops
 * a camera animation or a glide. Disposing the result removes it all.
 */
export function attachZoomPan(scene: Scene, surface: Surface, options?: ZoomPanOptions): IDisposable {
  const subscriptions = new DisposableStore()
  const camera = surface.camera
  const observer = scene.pointerObserver
  const panEnabled = options?.pan ?? true
  const pinchEnabled = options?.pinch ?? true
  const wheelAction = options?.wheel ?? "pan"
  const ctrlWheelAction = options?.ctrlWheel ?? "zoom"

  const now = options?.now ?? (() => performance.now())
  const inertia = options?.inertia
    ? {
        timeConstant: (typeof options.inertia === "object" ? options.inertia.timeConstant : undefined) ?? 325,
        minSpeed: (typeof options.inertia === "object" ? options.inertia.minSpeed : undefined) ?? 0.1,
      }
    : null
  const doubleClick = options?.doubleClickZoom
    ? {
        factor: (typeof options.doubleClickZoom === "object" ? options.doubleClickZoom.factor : undefined) ?? 2,
        duration: (typeof options.doubleClickZoom === "object" ? options.doubleClickZoom.duration : undefined) ?? 250,
        suppressClicks: (typeof options.doubleClickZoom === "object" ? options.doubleClickZoom.suppressClicks : undefined) ?? true,
      }
    : null
  if (doubleClick?.suppressClicks) {
    const previousDelay = scene.clickDelay ?? 0
    scene.clickDelay = Math.max(previousDelay, DOUBLE_TAP_MS)
    subscriptions.add({
      dispose: () => {
        if (scene.clickDelay === Math.max(previousDelay, DOUBLE_TAP_MS)) scene.clickDelay = previousDelay
      },
    })
  }

  // Kinetic panning: recent drag moves, and the glide after a release.
  const samples: { time: number; delta: Point }[] = []
  let glide: { velocity: Point; last: number; release: () => void; subscription: IDisposable } | null = null
  const stopGlide = () => {
    if (!glide) return
    glide.subscription.dispose()
    glide.release()
    glide = null
  }
  const startGlide = () => {
    if (!inertia) return
    const time = now()
    const recent = samples.filter(sample => time - sample.time <= INERTIA_WINDOW_MS)
    samples.length = 0
    if (recent.length < 2 || time - recent[recent.length - 1].time > INERTIA_STALE_MS) return
    const span = Math.max(16, time - recent[0].time)
    let sum = Point.zero
    for (const sample of recent) sum = sum.add(sample.delta)
    const velocity = sum.divide(span)
    if (velocity.length < inertia.minSpeed) return
    const scheduler = camera.scheduler
    glide = {
      velocity,
      last: time,
      release: scheduler.acquireAutoUpdate(),
      subscription: scheduler.onUpdate.subscribe(() => {
        if (!glide) return
        const t = now()
        const dt = Math.min(64, t - glide.last)
        glide.last = t
        if (dt <= 0) return
        let moved: boolean
        try {
          moved = camera.pan(glide.velocity.multiply(dt / camera.currentZoom.value))
        } catch (error) {
          stopGlide()
          throw error
        }
        if (!moved) {
          // Held at the edge of the bounds.
          stopGlide()
          return
        }
        glide.velocity = glide.velocity.multiply(Math.exp(-dt / inertia.timeConstant))
        if (glide.velocity.length < 0.01) stopGlide()
      }),
    }
  }
  subscriptions.add({ dispose: stopGlide })

  /**
   * A pointer position (CSS pixels from the canvas) in the surface's own CSS pixels; null when it is
   * outside the surface, which then leaves the event to whatever is there (another surface, a minimap).
   */
  const toSurface = (position: Point): Point | null => {
    if (typeof scene.surfaceBounds !== "function") {
      return position
    }
    const rect = scene.surfaceBounds(surface)
    if (!rect) {
      return position
    }
    const dpr = camera.dpr.value
    const x = position.x - rect.x / dpr
    const y = position.y - rect.y / dpr
    if (x < 0 || y < 0 || x > rect.width / dpr || y > rect.height / dpr) {
      return null
    }
    // A surface over this one with a controller of its own (a minimap) takes the event there.
    const device = position.multiply(dpr)
    const surfaces = scene.surfaces
    const others = controlled.get(scene)
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const other = surfaces[i]
      if (other === surface) {
        break
      }
      if (others?.has(other) && scene.surfaceBounds(other)?.contains(device)) {
        return null
      }
    }
    return x === position.x && y === position.y ? position : new Point(x, y)
  }
  /** The surface's top-left in the canvas, in CSS pixels, for positions that may leave it (a drag, a pinch). */
  const surfaceOffset = (): Point => {
    const rect = typeof scene.surfaceBounds === "function" ? scene.surfaceBounds(surface) : null
    if (!rect || (rect.x === 0 && rect.y === 0)) {
      return Point.zero
    }
    const dpr = camera.dpr.value
    return new Point(rect.x / dpr, rect.y / dpr)
  }

  // Double taps: where and when the last tap ended, and where the current press began.
  let lastTap: { time: number; position: Point } | null = null
  const presses = new Map<number, { time: number; position: Point; moved: boolean }>()

  let mine = controlled.get(scene)
  if (!mine) {
    mine = new Set()
    controlled.set(scene, mine)
  }
  const surfacesControlled = mine
  surfacesControlled.add(surface)
  subscriptions.add({ dispose: () => surfacesControlled.delete(surface) })

  if (options?.minZoom != undefined || options?.maxZoom != undefined) {
    subscriptions.add(camera.addZoomInterceptor(createMinMaxZoomInterceptor(options.minZoom, options.maxZoom)))
  }
  const bounds = options?.bounds
  if (bounds !== undefined) {
    subscriptions.add(camera.addPanInterceptor(createBoundsPanInterceptor(bounds, options?.keepInView)))
    if (isVariable(bounds)) {
      subscriptions.add(bounds.subscribeSilent(() => camera.applyPanLimits()))
    }
    // A resize changes what is on screen.
    const size = (surface as Partial<Surface>).size
    if (size) {
      subscriptions.add(size.subscribeSilent(() => camera.applyPanLimits()))
    }
  }

  /** The pointer that pans; null when not dragging. Set through {@link setDragPointer}. */
  let dragPointer: number | null = null
  const holdHover = (options?.holdHover ?? true) && typeof scene.holdHover === "function"
  let hoverHold: IDisposable | null = null
  /** Starts or ends a drag; views' hover is held while one is in progress. */
  const setDragPointer = (pointerId: number | null) => {
    dragPointer = pointerId
    if (pointerId !== null && holdHover && !hoverHold) {
      hoverHold = scene.holdHover()
    } else if (pointerId === null && hoverHold) {
      const hold = hoverHold
      hoverHold = null
      hold.dispose()
    }
  }
  subscriptions.add({ dispose: () => setDragPointer(null) })
  /** The two pointers of a pinch, at their positions at the previous step. */
  let pinch: { a: number; b: number; positionA: Point; positionB: Point } | null = null

  const startPinch = () => {
    const active = observer.activePointers
    if (!pinchEnabled || active.size < 2) {
      return
    }
    const [[a, positionA], [b, positionB]] = active
    pinch = { a, b, positionA, positionB }
    setDragPointer(null)
  }

  subscriptions.add(
    observer.onPointerDown.subscribe(event => {
      if (observer.activePointers.size < 2 && toSurface(event.viewportPosition) === null) {
        // A press on another surface (a minimap) is not this controller's.
        return
      }
      // Touching the view stops a glide or a camera animation where it is.
      stopGlide()
      camera.stopAnimation()
      samples.length = 0
      presses.set(event.pointerId, { time: now(), position: event.viewportPosition, moved: observer.activePointers.size >= 2 })
      if (observer.activePointers.size >= 2) {
        for (const press of presses.values()) press.moved = true
        startPinch()
        return
      }
      if (!panEnabled) {
        return
      }
      if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 1) {
        return
      }
      const shouldStart = options?.shouldPanStart
        ? options.shouldPanStart(event, camera.cssToWorld(toSurface(event.viewportPosition) ?? event.viewportPosition))
        : true
      setDragPointer(shouldStart ? event.pointerId : null)
    }),
    observer.onPointerMove.subscribe(event => {
      if (pinch) {
        if (event.pointerId !== pinch.a && event.pointerId !== pinch.b) {
          return
        }
        const fromA = pinch.positionA
        const fromB = pinch.positionB
        if (event.pointerId === pinch.a) {
          pinch.positionA = event.viewportPosition
        } else {
          pinch.positionB = event.viewportPosition
        }
        const toA = pinch.positionA
        const toB = pinch.positionB
        const step = pinchStep(fromA, fromB, toA, toB)
        if (step.scale !== 1) {
          camera.zoom(step.scale, camera.cssToWorld(step.anchor.subtract(surfaceOffset())))
        }
        if (!step.translation.isZero) {
          camera.pan(step.translation.divide(camera.currentZoom.value))
        }
        return
      }
      const press = presses.get(event.pointerId)
      if (press && !press.moved && press.position.distance(event.viewportPosition) > TAP_SLOP) {
        press.moved = true
      }
      if (dragPointer !== event.pointerId) {
        return
      }
      camera.pan(event.movement.divide(camera.currentZoom.value))
      if (inertia) {
        samples.push({ time: now(), delta: event.movement })
        if (samples.length > 32) samples.shift()
      }
    }),
  )
  const endPointer = (event: PointerObserveEvent, cancelled: boolean) => {
    const press = presses.get(event.pointerId)
    presses.delete(event.pointerId)
    if (dragPointer === event.pointerId) {
      setDragPointer(null)
      if (!cancelled && !pinch) startGlide()
    }
    if (doubleClick && press && !cancelled && !press.moved && (event.button === 0 || event.pointerType !== "mouse")) {
      const time = now()
      if (time - press.time <= TAP_MS) {
        if (lastTap && time - lastTap.time <= DOUBLE_TAP_MS && lastTap.position.distance(event.viewportPosition) <= DOUBLE_TAP_DISTANCE) {
          lastTap = null
          stopGlide()
          const anchor = camera.cssToWorld(event.viewportPosition.subtract(surfaceOffset()))
          const factor = event.shiftKey ? 1 / doubleClick.factor : doubleClick.factor
          camera.zoomToAnimated(camera.limitZoom(camera.currentZoom.value * factor), {
            anchor,
            duration: doubleClick.duration,
            interpolator: animationInterpolators.easeOut,
          })
        } else {
          lastTap = { time, position: event.viewportPosition }
        }
      }
    }
    if (pinch && (event.pointerId === pinch.a || event.pointerId === pinch.b)) {
      pinch = null
      // The finger left down carries on as a drag, so lifting one finger does not jump the view.
      const [remaining] = Array.from(observer.activePointers.keys())
      setDragPointer(panEnabled && remaining !== undefined ? remaining : null)
    }
  }
  subscriptions.add(
    observer.onPointerUp.subscribe(event => endPointer(event, false)),
    observer.onPointerCancel.subscribe(event => endPointer(event, true)),
  )

  subscriptions.add(
    observer.onWheel.subscribe(event => {
      if (options?.shouldHandleWheel && !options.shouldHandleWheel(event)) {
        return
      }
      const position = toSurface(event.viewportPosition)
      if (position === null) {
        return
      }
      const action = event.ctrlKey || event.metaKey ? ctrlWheelAction : wheelAction
      if (action === "none") {
        return
      }
      event.preventDefault()
      stopGlide()
      camera.stopAnimation()
      if (action === "pan") {
        let delta = new Point(
          wheelDeltaPixels(event.delta.x, event.deltaMode),
          wheelDeltaPixels(event.delta.y, event.deltaMode),
        )
        if (event.shiftKey && delta.x === 0) {
          delta = delta.swap()
        }
        camera.pan(delta.negate().divide(camera.currentZoom.value))
        return
      }
      const zoom = wheelZoomFactor(event, options?.wheelZoom)
      camera.zoom(zoom, camera.cssToWorld(position))
    }),
  )

  if (options?.keys ?? true) {
    scene.keyboardObserver.onKeyDown
      .subscribe((e: KeyboardObserveEvent) => {
        const zoomIn = e.key === "+" || e.key === "="
        const zoomOut = e.key === "-" || e.key === "_"
        if (!(zoomIn || zoomOut) || e.altKey || e.ctrlKey || e.metaKey) {
          return
        }
        e.preventDefault()
        camera.zoom(zoomIn ? 2 : 0.5, camera.getScreenCenterWorld())
      })
      .disposeWith(subscriptions)
  }

  return subscriptions
}
