import { DisposableStore, type IDisposable } from "@tioniq/disposiq"
import { isVariable, type Var, type VarOrVal, Vary } from "@tioniq/eventiq"
import { prefersReducedMotion } from "./animation/reduced-motion"
import type { TweenTarget } from "./animation/tween"
import type { Point } from "./geo/point"
import { pinchStep, wheelDeltaPixels, type WheelZoomOptions, wheelZoomFactor } from "./input/gestures"
import type { KeyboardObserveEvent } from "./input/keyboard-observer"
import type { PointerObserveEvent, WheelObserveEvent } from "./input/pointer-observer"
import type { Scene } from "./scene"
import { defaultScheduler, type FrameScheduler } from "./update/scheduler"
import type { WheelAction } from "./zoom-pan"

/** A stretch of one axis, from `start` to `end`: years on a timeline, days on a chart, pixels on screen. */
export interface Range {
  readonly start: number
  readonly end: number
}

/** What a range may be: see {@link clampRange}. */
export interface RangeLimits {
  /** The range stays inside these. Null or absent: unbounded. */
  readonly bounds?: Range | null
  /** The narrowest span. Default 0. */
  readonly minSpan?: number
  /** The widest span. Default the span of `bounds`, or unlimited. */
  readonly maxSpan?: number
}

/**
 * `range` made to fit `limits`: its span limited to `[minSpan, maxSpan]` (keeping its middle), then
 * moved inside `bounds`. Returns `range` itself when it already fits.
 */
export function clampRange(range: Range, limits: RangeLimits): Range {
  const bounds = limits.bounds ?? null
  const maxSpan = Math.min(limits.maxSpan ?? Infinity, bounds ? bounds.end - bounds.start : Infinity)
  const minSpan = Math.min(limits.minSpan ?? 0, maxSpan)
  let start = range.start
  let span = range.end - range.start
  if (span < minSpan || span > maxSpan) {
    const middle = (range.start + range.end) / 2
    span = span < minSpan ? minSpan : maxSpan
    start = middle - span / 2
  }
  if (bounds) {
    if (start < bounds.start) {
      start = bounds.start
    } else if (start + span > bounds.end) {
      start = bounds.end - span
    }
  }
  if (start === range.start && start + span === range.end) {
    return range
  }
  return { start, end: start + span }
}

export interface RangeZoomOptions {
  /** The screen axis the range lies along. Default `"x"`. */
  readonly axis?: "x" | "y"
  /**
   * Where the range is drawn: the CSS pixels from the canvas's left (or top) edge at which `start` and
   * `end` appear. Default the canvas's whole width (or height).
   */
  readonly pixels?: VarOrVal<Range>
  /** The range never leaves these. Null or absent: unbounded. */
  readonly bounds?: VarOrVal<Range | null>
  /** The narrowest span the controls (and the commands) may reach. Default 0. */
  readonly minSpan?: VarOrVal<number>
  /** The widest span. Default the span of `bounds`, or unlimited. */
  readonly maxSpan?: VarOrVal<number>
  /** Whether dragging pans. Default true. */
  readonly pan?: boolean
  /**
   * Return false to leave a press to someone else (for example, a press on a mark that selects it). It
   * gets the pointer event (`viewportPosition` in CSS pixels from the canvas) and the value of the
   * range under the pointer, ready for hit-testing your own content:
   * `shouldPanStart: (e, value) => !marks.some(m => m.row === rowAt(e.viewportPosition.y) && m.start <= value && value <= m.end)`.
   */
  readonly shouldPanStart?: (event: PointerObserveEvent, value: number) => boolean
  /** What the plain wheel does. Default `"zoom"`, about the pointer. `"pan"` moves along the axis. */
  readonly wheel?: WheelAction
  /** What the wheel does with Ctrl or Meta held, which is also how browsers report trackpad pinches. Default `"zoom"`. */
  readonly ctrlWheel?: WheelAction
  /** What the wheel does with Shift held. Default `"pan"`; `"none"` leaves it to you (say, to scroll rows). */
  readonly shiftWheel?: WheelAction
  /**
   * For the `"x"` axis: a wheel event that moves more sideways than up or down (a trackpad swipe, a
   * tilting wheel) pans along the axis. Default true.
   */
  readonly swipe?: boolean
  /** Fine-tunes wheel zooming; a trackpad's small deltas zoom in proportion to their size. */
  readonly wheelZoom?: WheelZoomOptions
  /** False leaves a wheel event to someone else. */
  readonly shouldHandleWheel?: (event: WheelObserveEvent) => boolean
  /** Whether two pointers pinch-zoom and pan the range. Default true. */
  readonly pinch?: boolean
  /** Whether `+`/`=` and `-`/`_` zoom in and out about the middle. Default true. */
  readonly keys?: boolean
  /**
   * Milliseconds: wheel zooms and animated commands ease toward where they are going with this time
   * constant (about 63% of the way per time constant), and a new wheel tick carries on from the goal
   * of the last. 0 makes them jumps. Default 90.
   */
  readonly timeConstant?: number
  /**
   * Kinetic panning: a drag released while moving glides on and slows down. True for the defaults, or
   * `timeConstant` (ms for the speed to fall to about a third, default 325) and `minSpeed` (CSS pixels
   * per millisecond below which a release does not glide, default 0.1). Default on.
   */
  readonly inertia?: boolean | { readonly timeConstant?: number; readonly minSpeed?: number }
  /** Keeps views' hover where it was while a drag pans (see `Scene.holdHover`). Default true. */
  readonly holdHover?: boolean
  /** Eases and glides even when the user prefers reduced motion. By default such a user gets jumps. */
  readonly ignoreReducedMotion?: boolean
  /** The frame loop to animate on. Default the scene's. */
  readonly scheduler?: FrameScheduler
  /** The clock, in milliseconds. Default `performance.now`; tests pass their own. */
  readonly now?: () => number
}

/** Options of the {@link RangeZoom} commands that zoom. */
export interface RangeZoomByOptions {
  /** The value that stays where it is on screen. Default the middle of the range. */
  readonly at?: number
  /** Eases there. Default true. */
  readonly animate?: boolean
}

/** The controller {@link attachRangeZoom} returns. Disposing it removes its listeners and stops it. */
export interface RangeZoom extends IDisposable {
  /** Where the range is heading: the end of an eased zoom, a flight or a glide's start; the range itself at rest. */
  readonly goal: Range
  /** Whether an eased zoom, a flight or a glide is moving the range. */
  readonly animating: boolean
  /** Whether a drag or a pinch is moving the range. */
  readonly dragging: Var<boolean>
  /** Zooms in by `factor` (2 halves the span, 0.5 doubles it) about `options.at`, eased by default. */
  zoomBy(factor: number, options?: RangeZoomByOptions): void
  /** Moves the range by `delta` in its own units, eased by default. */
  panBy(delta: number, animate?: boolean): void
  /** Shows `range`, limited to the bounds and spans; at once by default, eased with `animate`. */
  setRange(range: Range, animate?: boolean): void
  /** Shows the whole of `bounds`, eased by default. Does nothing without bounds. */
  fit(animate?: boolean): void
  /** Stops an eased zoom, a flight or a glide where it is. */
  stop(): void
  /** The value at a CSS pixel along the axis (from the canvas's edge), in the range as it is now. */
  valueAt(pixel: number): number
  /** The CSS pixel along the axis (from the canvas's edge) at which a value is drawn, in the range as it is now. */
  pixelOf(value: number): number
}

/** A release this long after the last move does not glide: the pointer had stopped. */
const INERTIA_STALE_MS = 60
/** How far back the release speed is measured. */
const INERTIA_WINDOW_MS = 100

type Goal = { kind: "anchor"; span: number; value: number; ratio: number } | { kind: "range"; range: Range }

/**
 * Zoom and pan along one axis, driving a range variable instead of a surface's camera: the time axis of
 * a chart or a timeline, which zooms its years while its rows keep their height. The views draw in a
 * screen-fixed layer (`attachCamera: false`) and place themselves from the range, so a zoom repaints
 * only the layers that read it.
 *
 * - The wheel zooms about the value under the pointer, eased; a trackpad's small deltas zoom in
 *   proportion. A sideways swipe or Shift+wheel pans.
 * - A drag pans and, released while moving, glides on; two fingers pinch-zoom and pan.
 * - The range stays inside `bounds` with its span between `minSpan` and `maxSpan`.
 * - `zoomBy`, `panBy`, `setRange` and `fit` move it from code.
 * - For a user who prefers reduced motion, easing and glides become jumps.
 *
 * The range is read back at every step, so writing it yourself is fine; a glide or an eased zoom
 * carries on from where you put it.
 *
 * ```ts
 * const range = createVar({ start: 0, end: 365 })
 * const zoom = attachRangeZoom(scene, range, { bounds: { start: 0, end: 1095 }, minSpan: 14, pixels: plot.map(p => ({ start: p.left, end: p.left + p.width })) })
 * ```
 */
export function attachRangeZoom(scene: Scene, range: TweenTarget<Range>, options?: RangeZoomOptions): RangeZoom {
  const subscriptions = new DisposableStore()
  const observer = scene.pointerObserver
  const horizontal = (options?.axis ?? "x") === "x"
  const along = (point: Point) => (horizontal ? point.x : point.y)
  const panEnabled = options?.pan ?? true
  const pinchEnabled = options?.pinch ?? true
  const wheelAction = options?.wheel ?? "zoom"
  const ctrlWheelAction = options?.ctrlWheel ?? "zoom"
  const shiftWheelAction = options?.shiftWheel ?? "pan"
  const swipe = horizontal && (options?.swipe ?? true)
  const timeConstant = Math.max(0, options?.timeConstant ?? 90)
  const scheduler = options?.scheduler ?? scene.scheduler ?? defaultScheduler
  const now = options?.now ?? (() => performance.now())
  const inertia =
    (options?.inertia ?? true) !== false
      ? {
          timeConstant: (typeof options?.inertia === "object" ? options.inertia.timeConstant : undefined) ?? 325,
          minSpeed: (typeof options?.inertia === "object" ? options.inertia.minSpeed : undefined) ?? 0.1,
        }
      : null
  const reduced = () => !options?.ignoreReducedMotion && prefersReducedMotion()
  const dragging = new Vary(false)

  const read = <T>(value: VarOrVal<T> | undefined): T | undefined => (isVariable(value) ? (value as Var<T>).value : value)
  const limits = (): RangeLimits => ({
    bounds: read(options?.bounds) ?? null,
    minSpan: read(options?.minSpan),
    maxSpan: read(options?.maxSpan),
  })
  const pixels = (): Range => {
    const given = read(options?.pixels)
    if (given) {
      return given
    }
    const size = scene.size?.value
    const dpr = scene.dpr?.value || 1
    return { start: 0, end: size ? (horizontal ? size.width : size.height) / dpr : 0 }
  }
  const pixelSize = () => {
    const p = pixels()
    return Math.max(1, p.end - p.start)
  }
  const ratioAt = (pixel: number) => {
    const p = pixels()
    return (pixel - p.start) / Math.max(1, p.end - p.start)
  }
  const valueAtPixel = (pixel: number) => {
    const current = range.value
    return current.start + ratioAt(pixel) * (current.end - current.start)
  }
  const spanLimits = () => {
    const l = limits()
    const max = Math.min(l.maxSpan ?? Infinity, l.bounds ? l.bounds.end - l.bounds.start : Infinity)
    return { min: Math.min(l.minSpan ?? 0, max), max }
  }
  /** Writes a range, limited, only when it changed. */
  const write = (next: Range) => {
    const clamped = clampRange(next, limits())
    const current = range.value
    if (current.start !== clamped.start || current.end !== clamped.end) {
      range.value = clamped
    }
    return clamped
  }

  // ---------- the motion: an eased goal, or a glide ----------
  let goal: Goal | null = null
  /** Range units per millisecond. */
  let glide = 0
  let last = 0
  let release: (() => void) | null = null
  let frameSubscription: IDisposable | null = null

  const idle = () => {
    goal = null
    glide = 0
    frameSubscription?.dispose()
    frameSubscription = null
    release?.()
    release = null
  }
  subscriptions.add({ dispose: idle })

  const step = () => {
    const time = now()
    const dt = Math.min(64, Math.max(0, time - last))
    last = time
    if (dt <= 0) {
      return
    }
    let current = range.value
    if (goal) {
      const k = 1 - Math.exp(-dt / Math.max(1, timeConstant))
      const span = current.end - current.start
      if (goal.kind === "anchor") {
        const gap = Math.log(goal.span / span)
        const next = Math.abs(gap) < 0.001 || !Number.isFinite(gap) ? goal.span : Math.exp(Math.log(span) + gap * k)
        const start = goal.value - next * goal.ratio
        current = write({ start, end: start + next })
        if (next === goal.span) {
          goal = null
        }
      } else {
        const target = goal.range
        const spanGoal = target.end - target.start
        const gap = Math.log(spanGoal / span)
        const middleGap = (target.start + target.end) / 2 - (current.start + current.end) / 2
        if ((Math.abs(gap) < 0.001 || !Number.isFinite(gap)) && Math.abs(middleGap) < Math.abs(spanGoal) * 1e-4) {
          current = write(target)
          goal = null
        } else {
          const next = Math.exp(Math.log(span) + gap * k)
          const middle = (current.start + current.end) / 2 + middleGap * k
          current = write({ start: middle - next / 2, end: middle + next / 2 })
        }
      }
    }
    if (glide !== 0 && inertia) {
      const span = current.end - current.start
      const start = current.start + glide * dt
      const written = write({ start, end: start + span })
      const hitEdge = Math.abs(written.start - start) > span * 1e-9
      glide *= Math.exp(-dt / inertia.timeConstant)
      // Slower than a hundredth of a pixel per millisecond: stopped.
      if (hitEdge || Math.abs(glide) * (pixelSize() / Math.max(1e-12, span)) < 0.01) {
        glide = 0
      }
    }
    if (goal === null && glide === 0) {
      idle()
    }
  }

  const run = () => {
    if (frameSubscription) {
      return
    }
    last = now()
    frameSubscription = scheduler.onUpdate.subscribe(() => {
      try {
        step()
      } catch (error) {
        idle()
        throw error
      }
    })
    release = scheduler.acquireAutoUpdate()
  }

  /** Where the range ends up when the motion running now is done. */
  const goalRange = (): Range => {
    const current = range.value
    if (!goal) {
      return current
    }
    if (goal.kind === "range") {
      return goal.range
    }
    const start = goal.value - goal.span * goal.ratio
    return clampRange({ start, end: start + goal.span }, limits())
  }

  /** Zooms about the value at `ratio` of the range by `factor`, eased or not. */
  const zoomAbout = (factor: number, ratio: number, animate: boolean) => {
    if (!(factor > 0) || !Number.isFinite(factor)) {
      return
    }
    const current = range.value
    const span = current.end - current.start
    const value = current.start + ratio * span
    const { min, max } = spanLimits()
    if (!animate || timeConstant === 0 || reduced()) {
      idle()
      const next = Math.min(max, Math.max(min, span / factor))
      const start = value - next * ratio
      write({ start, end: start + next })
      return
    }
    const base = goal ? goalRange().end - goalRange().start : span
    const next = Math.min(max, Math.max(min, base / factor))
    if (next === span && goal === null) {
      return
    }
    glide = 0
    goal = { kind: "anchor", span: next, value, ratio }
    run()
  }

  const flyTo = (target: Range, animate: boolean) => {
    const clamped = clampRange(target, limits())
    if (!animate || timeConstant === 0 || reduced()) {
      idle()
      write(clamped)
      return
    }
    glide = 0
    goal = { kind: "range", range: { start: clamped.start, end: clamped.end } }
    run()
  }

  // Changed limits apply to the range at once.
  for (const option of [options?.bounds, options?.minSpan, options?.maxSpan]) {
    if (isVariable(option)) {
      subscriptions.add(
        (option as Var<unknown>).subscribeSilent(() => {
          if (goal?.kind === "range") {
            goal = { kind: "range", range: clampRange(goal.range, limits()) }
          }
          write(range.value)
        }),
      )
    }
  }

  // ---------- pointers: drag, glide, pinch ----------
  const samples: { time: number; delta: number }[] = []
  let dragPointer: number | null = null
  let pinch: { a: number; b: number; positionA: Point; positionB: Point } | null = null
  const holdHover = (options?.holdHover ?? true) && typeof scene.holdHover === "function"
  let hoverHold: IDisposable | null = null
  const setDragPointer = (pointerId: number | null) => {
    dragPointer = pointerId
    const active = pointerId !== null || pinch !== null
    if (active && holdHover && !hoverHold) {
      hoverHold = scene.holdHover()
    } else if (!active && hoverHold) {
      const hold = hoverHold
      hoverHold = null
      hold.dispose()
    }
    dragging.value = active
  }
  subscriptions.add({
    dispose: () => {
      pinch = null
      setDragPointer(null)
    },
  })

  const startGlide = () => {
    if (!inertia || reduced()) {
      samples.length = 0
      return
    }
    const time = now()
    const recent = samples.filter(sample => time - sample.time <= INERTIA_WINDOW_MS)
    samples.length = 0
    if (recent.length < 2 || time - recent[recent.length - 1].time > INERTIA_STALE_MS) {
      return
    }
    const elapsed = Math.max(16, time - recent[0].time)
    let sum = 0
    for (const sample of recent) sum += sample.delta
    const speed = sum / elapsed
    if (Math.abs(speed) < inertia.minSpeed) {
      return
    }
    const current = range.value
    goal = null
    glide = (-speed * (current.end - current.start)) / pixelSize()
    run()
  }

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
      idle()
      samples.length = 0
      if (observer.activePointers.size >= 2) {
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
        ? options.shouldPanStart(event, valueAtPixel(along(event.viewportPosition)))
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
        const pinchMove = pinchStep(fromA, fromB, pinch.positionA, pinch.positionB)
        const current = range.value
        const span = current.end - current.start
        const ratio = ratioAt(along(pinchMove.anchor))
        const value = current.start + ratio * span
        const { min, max } = spanLimits()
        const next = Math.min(max, Math.max(min, span / pinchMove.scale))
        const start = value - next * ratio - (along(pinchMove.translation) / pixelSize()) * next
        write({ start, end: start + next })
        return
      }
      if (dragPointer !== event.pointerId) {
        return
      }
      const delta = along(event.movement)
      if (delta === 0) {
        return
      }
      const current = range.value
      const shift = (delta / pixelSize()) * (current.end - current.start)
      write({ start: current.start - shift, end: current.end - shift })
      samples.push({ time: now(), delta })
      if (samples.length > 32) samples.shift()
    }),
  )
  const endPointer = (event: PointerObserveEvent, cancelled: boolean) => {
    if (pinch && (event.pointerId === pinch.a || event.pointerId === pinch.b)) {
      pinch = null
      // The finger left down carries on as a drag, so lifting one finger does not jump the range.
      const remaining = Array.from(observer.activePointers.keys()).find(id => id !== event.pointerId)
      setDragPointer(panEnabled && remaining !== undefined ? remaining : null)
      samples.length = 0
      return
    }
    if (dragPointer === event.pointerId) {
      setDragPointer(null)
      if (!cancelled) startGlide()
    }
  }
  subscriptions.add(
    observer.onPointerUp.subscribe(event => endPointer(event, false)),
    observer.onPointerCancel.subscribe(event => endPointer(event, true)),
  )

  // ---------- the wheel ----------
  subscriptions.add(
    observer.onWheel.subscribe(event => {
      if (options?.shouldHandleWheel && !options.shouldHandleWheel(event)) {
        return
      }
      const dx = wheelDeltaPixels(event.delta.x, event.deltaMode)
      const dy = wheelDeltaPixels(event.delta.y, event.deltaMode)
      const sideways = swipe && !event.ctrlKey && !event.metaKey && Math.abs(dx) > Math.abs(dy)
      const action = sideways
        ? "pan"
        : event.ctrlKey || event.metaKey
          ? ctrlWheelAction
          : event.shiftKey
            ? shiftWheelAction
            : wheelAction
      if (action === "none") {
        return
      }
      event.preventDefault()
      if (action === "pan") {
        // Along the axis: a sideways swipe's own delta, else whichever the wheel gave.
        const pixels = sideways ? dx : horizontal ? dx || dy : dy || dx
        if (pixels === 0) {
          return
        }
        idle()
        const current = range.value
        const shift = (pixels / pixelSize()) * (current.end - current.start)
        write({ start: current.start + shift, end: current.end + shift })
        return
      }
      if (dy === 0) {
        return
      }
      zoomAbout(wheelZoomFactor(event, options?.wheelZoom), ratioAt(along(event.viewportPosition)), true)
    }),
  )

  if (options?.keys ?? true) {
    subscriptions.add(
      scene.keyboardObserver.onKeyDown.subscribe((e: KeyboardObserveEvent) => {
        const zoomIn = e.key === "+" || e.key === "="
        const zoomOut = e.key === "-" || e.key === "_"
        if (!(zoomIn || zoomOut) || e.altKey || e.ctrlKey || e.metaKey) {
          return
        }
        e.preventDefault()
        zoomAbout(zoomIn ? 2 : 0.5, 0.5, true)
      }),
    )
  }

  return {
    get goal() {
      return goalRange()
    },
    get animating() {
      return frameSubscription !== null
    },
    dragging,
    zoomBy(factor: number, zoomOptions?: RangeZoomByOptions) {
      const current = range.value
      const span = current.end - current.start
      const ratio = zoomOptions?.at === undefined || span === 0 ? 0.5 : (zoomOptions.at - current.start) / span
      zoomAbout(factor, ratio, zoomOptions?.animate ?? true)
    },
    panBy(delta: number, animate = true) {
      const target = goalRange()
      flyTo({ start: target.start + delta, end: target.end + delta }, animate)
    },
    setRange(next: Range, animate = false) {
      flyTo(next, animate)
    },
    fit(animate = true) {
      const bounds = limits().bounds
      if (bounds) {
        flyTo(bounds, animate)
      }
    },
    stop: idle,
    valueAt: valueAtPixel,
    pixelOf(value: number) {
      const current = range.value
      const p = pixels()
      const span = current.end - current.start
      return p.start + (span === 0 ? 0 : ((value - current.start) / span) * (p.end - p.start))
    },
    dispose() {
      subscriptions.dispose()
    },
  }
}
