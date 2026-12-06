// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { KeyboardObserver } from "../src/input/keyboard-observer"
import { PointerObserver } from "../src/input/pointer-observer"
import { attachRangeZoom, clampRange, type Range, type RangeZoomOptions } from "../src/range-zoom"
import type { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
})

function pointer(type: string, init: { id?: number; x: number; y: number; kind?: string; primary?: boolean }) {
  return new PointerEvent(type, {
    pointerId: init.id ?? 1,
    clientX: init.x,
    clientY: init.y,
    button: 0,
    isPrimary: init.primary ?? true,
    pointerType: init.kind ?? "mouse",
    bubbles: true,
    cancelable: true,
  })
}

function wheel(init: { x?: number; y?: number; dx?: number; dy: number; ctrl?: boolean; shift?: boolean }) {
  const event = new WheelEvent("wheel", { deltaX: init.dx ?? 0, deltaY: init.dy, deltaMode: 0, bubbles: true, cancelable: true })
  // happy-dom leaves a WheelEvent's position and modifier keys out.
  Object.defineProperties(event, {
    clientX: { value: init.x ?? 200 },
    clientY: { value: init.y ?? 100 },
    ctrlKey: { value: init.ctrl ?? false },
    shiftKey: { value: init.shift ?? false },
    metaKey: { value: false },
    altKey: { value: false },
  })
  return event
}

/** A range of 0 to 100 drawn across 400 CSS pixels, on a hand-driven clock and scheduler. */
function controls(options?: RangeZoomOptions, start: Range = { start: 0, end: 100 }) {
  const canvas = document.createElement("canvas")
  document.body.appendChild(canvas)
  canvas.setPointerCapture = () => {}
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} } as DOMRect)
  let time = 1000
  let frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = {
    pointerObserver: new PointerObserver(canvas),
    keyboardObserver: new KeyboardObserver(canvas),
    scheduler,
  } as unknown as Scene
  const range = createVar(start)
  const zoom = attachRangeZoom(scene, range, { pixels: { start: 0, end: 400 }, now: () => time, ...options })
  const wait = (ms: number) => {
    time += ms
  }
  const frame = (ms = 16) => {
    time += ms
    const due = frames
    frames = []
    for (const run of due) run()
  }
  const settle = () => {
    for (let i = 0; i < 500 && zoom.animating; i++) frame()
  }
  const fire = (type: string, init: Parameters<typeof pointer>[1]) => canvas.dispatchEvent(pointer(type, init))
  const scroll = (init: Parameters<typeof wheel>[0]) => {
    const event = wheel(init)
    canvas.dispatchEvent(event)
    return event
  }
  return { canvas, range, zoom, scheduler, wait, frame, settle, fire, scroll }
}

/** A drag from x 100 to `to`, 10 pixels every 10 ms, released `pause` ms after the last move. */
function drag(c: ReturnType<typeof controls>, to: number, pause = 0) {
  c.fire("pointerdown", { x: 100, y: 100 })
  for (let x = 110; x <= to; x += 10) {
    c.wait(10)
    c.fire("pointermove", { x, y: 100 })
  }
  c.wait(pause)
  c.fire("pointerup", { x: to, y: 100 })
}

describe("clampRange", () => {
  it("limits the span about its middle, then moves the range into its bounds", () => {
    const bounds = { start: 0, end: 100 }
    expect(clampRange({ start: 40, end: 42 }, { minSpan: 10 })).toEqual({ start: 36, end: 46 })
    expect(clampRange({ start: -20, end: 200 }, { bounds })).toEqual(bounds)
    expect(clampRange({ start: 90, end: 110 }, { bounds })).toEqual({ start: 80, end: 100 })
    expect(clampRange({ start: 0, end: 50 }, { maxSpan: 20 })).toEqual({ start: 15, end: 35 })
    const inside = { start: 10, end: 20 }
    expect(clampRange(inside, { bounds, minSpan: 5 })).toBe(inside)
  })
})

describe("attachRangeZoom: the wheel", () => {
  it("zooms about the value under the pointer, eased, and lands exactly", () => {
    const c = controls({ bounds: { start: 0, end: 100 } })
    const event = c.scroll({ x: 100, dy: -100 })
    expect(event.defaultPrevented).toBe(true)
    expect(c.zoom.animating).toBe(true)
    c.frame()
    const r = c.range.value
    expect(r.end - r.start).toBeLessThan(100)
    // The value under the pointer (a quarter across: 25) stays there.
    expect(c.zoom.valueAt(100)).toBeCloseTo(25, 6)
    c.settle()
    const span = c.range.value.end - c.range.value.start
    expect(span).toBeCloseTo(100 / 2 ** 0.2, 9)
    expect(c.zoom.valueAt(100)).toBeCloseTo(25, 6)
    expect(c.scheduler.holders).toBe(0)
  })

  it("adds a tick to where the last one was going, not to where the range is", () => {
    const c = controls()
    c.scroll({ dy: -100 })
    c.scroll({ dy: -100 })
    expect(c.zoom.goal.end - c.zoom.goal.start).toBeCloseTo(100 / 2 ** 0.4, 6)
    c.settle()
    expect(c.range.value.end - c.range.value.start).toBeCloseTo(100 / 2 ** 0.4, 6)
  })

  it("zooms a trackpad's small deltas in proportion", () => {
    const small = controls({ timeConstant: 0 })
    small.scroll({ dy: -4 })
    const large = controls({ timeConstant: 0 })
    large.scroll({ dy: -40 })
    const zoomOf = (c: ReturnType<typeof controls>) => Math.log(100 / (c.range.value.end - c.range.value.start))
    expect(zoomOf(large) / zoomOf(small)).toBeCloseTo(10, 6)
  })

  it("keeps the span between minSpan and maxSpan, and the range inside its bounds", () => {
    const c = controls({ bounds: { start: 0, end: 100 }, minSpan: 10, timeConstant: 0 })
    for (let i = 0; i < 20; i++) c.scroll({ x: 400, dy: -500 })
    expect(c.range.value).toEqual({ start: 90, end: 100 })
    for (let i = 0; i < 20; i++) c.scroll({ x: 0, dy: 500 })
    expect(c.range.value).toEqual({ start: 0, end: 100 })
  })

  it("pans for a sideways swipe and for Shift, and leaves what it does not handle", () => {
    const c = controls()
    c.scroll({ dx: 40, dy: 5 })
    expect(c.range.value).toEqual({ start: 10, end: 110 })
    c.scroll({ dy: 40, shift: true })
    expect(c.range.value).toEqual({ start: 20, end: 120 })

    const none = controls({ shiftWheel: "none", shouldHandleWheel: event => event.viewportPosition.y < 200 })
    expect(none.scroll({ dy: 40, shift: true }).defaultPrevented).toBe(false)
    expect(none.scroll({ dy: -40, y: 250 }).defaultPrevented).toBe(false)
    expect(none.range.value).toEqual({ start: 0, end: 100 })
  })

  it("jumps for a user who prefers reduced motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }))
    const c = controls()
    c.scroll({ dy: -100 })
    expect(c.zoom.animating).toBe(false)
    expect(c.range.value.end - c.range.value.start).toBeCloseTo(100 / 2 ** 0.2, 9)
  })
})

describe("attachRangeZoom: pointers", () => {
  it("drags the range with the pointer, then glides and comes to rest", () => {
    const c = controls()
    drag(c, 200)
    // 100 pixels of 400 is a quarter of the span.
    expect(c.range.value.start).toBeCloseTo(-25)
    expect(c.zoom.animating).toBe(true)
    c.frame()
    expect(c.range.value.start).toBeLessThan(-25)
    c.settle()
    expect(c.scheduler.holders).toBe(0)
    // About speed × time constant: 1 px/ms × 325 ms, some 80 units.
    expect(c.range.value.start).toBeLessThan(-80)
    expect(c.range.value.start).toBeGreaterThan(-130)
  })

  it("does not glide when the pointer stopped, when turned off, or past the bounds", () => {
    const stopped = controls()
    drag(stopped, 200, 120)
    expect(stopped.zoom.animating).toBe(false)
    const off = controls({ inertia: false })
    drag(off, 200)
    expect(off.zoom.animating).toBe(false)
    const bounded = controls({ bounds: { start: -30, end: 100 } }, { start: 0, end: 50 })
    drag(bounded, 200)
    bounded.settle()
    expect(bounded.range.value).toEqual({ start: -30, end: 20 })
  })

  it("leaves a press to someone else when shouldPanStart says so, and reports dragging", () => {
    const values: number[] = []
    const c = controls({
      shouldPanStart: (event, value) => {
        values.push(value)
        return event.viewportPosition.y < 200
      },
    })
    const states: boolean[] = []
    c.zoom.dragging.subscribe(value => states.push(value))
    c.fire("pointerdown", { x: 100, y: 250 })
    c.fire("pointermove", { x: 150, y: 250 })
    c.fire("pointerup", { x: 150, y: 250 })
    expect(c.range.value).toEqual({ start: 0, end: 100 })
    drag(c, 150)
    expect(states).toEqual([false, true, false])
    // The value under each press: x 100 of 400 is a quarter of 0 to 100.
    expect(values).toEqual([25, 25])
  })

  it("pinches about the fingers' midpoint", () => {
    const c = controls()
    c.fire("pointerdown", { id: 1, x: 100, y: 100, kind: "touch" })
    c.fire("pointerdown", { id: 2, x: 300, y: 100, kind: "touch", primary: false })
    c.fire("pointermove", { id: 2, x: 500, y: 100, kind: "touch", primary: false })
    // The distance went from 200 to 400 about x 200 (value 50): the span halves, and the midpoint moved
    // 100 pixels right, taking the values with it.
    const r = c.range.value
    expect(r.end - r.start).toBeCloseTo(50)
    expect(c.zoom.valueAt(300)).toBeCloseTo(50)
  })
})

describe("attachRangeZoom: commands", () => {
  it("zooms, pans, sets and fits, eased or at once", () => {
    const c = controls({ bounds: { start: 0, end: 1000 } }, { start: 0, end: 100 })
    c.zoom.zoomBy(2, { animate: false })
    expect(c.range.value).toEqual({ start: 25, end: 75 })
    c.zoom.zoomBy(0.5, { at: 25, animate: false })
    expect(c.range.value).toEqual({ start: 25, end: 125 })
    c.zoom.panBy(-25, false)
    expect(c.range.value).toEqual({ start: 0, end: 100 })
    c.zoom.setRange({ start: 200, end: 300 })
    expect(c.range.value).toEqual({ start: 200, end: 300 })

    c.zoom.fit()
    expect(c.zoom.animating).toBe(true)
    expect(c.zoom.goal).toEqual({ start: 0, end: 1000 })
    c.frame()
    const midway = c.range.value
    expect(midway.end - midway.start).toBeGreaterThan(100)
    c.settle()
    expect(c.range.value).toEqual({ start: 0, end: 1000 })

    c.zoom.setRange({ start: 400, end: 500 }, true)
    c.frame()
    c.zoom.stop()
    expect(c.zoom.animating).toBe(false)
    const stopped = c.range.value
    c.frame()
    expect(c.range.value).toBe(stopped)
    expect(c.scheduler.holders).toBe(0)
  })

  it("maps pixels to values and back", () => {
    const c = controls(undefined, { start: 100, end: 200 })
    expect(c.zoom.valueAt(200)).toBe(150)
    expect(c.zoom.pixelOf(125)).toBe(100)
  })

  it("applies changed bounds at once, and stops on dispose", () => {
    const bounds = createVar<Range | null>({ start: 0, end: 100 })
    const c = controls({ bounds })
    bounds.value = { start: 0, end: 60 }
    expect(c.range.value).toEqual({ start: 0, end: 60 })
    c.zoom.fit()
    c.zoom.dispose()
    expect(c.scheduler.holders).toBe(0)
    c.scroll({ dy: -100 })
    expect(c.range.value).toEqual({ start: 0, end: 60 })
  })

  it("zooms with the keys", () => {
    const c = controls({ timeConstant: 0 })
    c.canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }))
    expect(c.range.value).toEqual({ start: 25, end: 75 })
  })
})
