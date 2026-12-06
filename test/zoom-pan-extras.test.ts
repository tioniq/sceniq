// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Camera } from "../src/camera"
import { Point } from "../src/geo/point"
import { KeyboardObserver } from "../src/input/keyboard-observer"
import { PointerObserver } from "../src/input/pointer-observer"
import type { Scene } from "../src/scene"
import type { Surface } from "../src/surface"
import { FrameScheduler } from "../src/update/scheduler"
import { attachZoomPan, type ZoomPanOptions } from "../src/zoom-pan"

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function pointer(type: string, init: { id?: number; x: number; y: number; kind?: string; shift?: boolean; primary?: boolean }) {
  return new PointerEvent(type, {
    pointerId: init.id ?? 1,
    clientX: init.x,
    clientY: init.y,
    button: 0,
    isPrimary: init.primary ?? true,
    pointerType: init.kind ?? "mouse",
    shiftKey: init.shift ?? false,
    bubbles: true,
    cancelable: true,
  })
}

/** Zoom-pan controls on a hand-driven clock and scheduler. */
function controls(options?: ZoomPanOptions) {
  const canvas = document.createElement("canvas")
  document.body.appendChild(canvas)
  canvas.setPointerCapture = () => {}
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} } as DOMRect)
  let time = 1000
  let frames: (() => void)[] = []
  vi.spyOn(performance, "now").mockImplementation(() => time)
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const context = { canvas: { width: 400, height: 300 }, getTransform: () => new DOMMatrix() }
  const camera = new Camera(context as unknown as CanvasRenderingContext2D, { scheduler })
  const scene = { pointerObserver: new PointerObserver(canvas), keyboardObserver: new KeyboardObserver(canvas) } as unknown as Scene
  const subscription = attachZoomPan(scene, { camera } as unknown as Surface, { now: () => time, ...options })
  const wait = (ms: number) => {
    time += ms
  }
  const frame = (ms = 16) => {
    time += ms
    const due = frames
    frames = []
    for (const run of due) run()
  }
  const fire = (type: string, init: Parameters<typeof pointer>[1]) => canvas.dispatchEvent(pointer(type, init))
  return { camera, scheduler, subscription, wait, frame, fire }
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

describe("attachZoomPan: inertia", () => {
  it("glides on after a quick release and slows to a stop", () => {
    const c = controls({ inertia: true })
    drag(c, 200)
    const released = c.camera.matrix.e
    expect(released).toBeCloseTo(100)
    expect(c.scheduler.holders).toBe(1)
    c.frame()
    const first = c.camera.matrix.e - released
    // About 1 pixel per millisecond for 16 ms.
    expect(first).toBeGreaterThan(10)
    c.frame()
    const second = c.camera.matrix.e - released - first
    expect(second).toBeLessThan(first)
    for (let i = 0; i < 200 && c.scheduler.holders > 0; i++) c.frame()
    expect(c.scheduler.holders).toBe(0)
    // It glides about speed × time constant: some 325 pixels.
    expect(c.camera.matrix.e - released).toBeGreaterThan(250)
    expect(c.camera.matrix.e - released).toBeLessThan(400)
  })

  it("does not glide when the pointer stopped before the release", () => {
    const c = controls({ inertia: true })
    drag(c, 200, 120)
    expect(c.scheduler.holders).toBe(0)
  })

  it("stops gliding when the pointer goes down again", () => {
    const c = controls({ inertia: true })
    drag(c, 200)
    c.frame()
    c.fire("pointerdown", { x: 300, y: 100 })
    const held = c.camera.matrix.e
    c.frame()
    expect(c.camera.matrix.e).toBe(held)
    expect(c.scheduler.holders).toBe(0)
  })

  it("is off by default", () => {
    const c = controls()
    drag(c, 200)
    expect(c.scheduler.holders).toBe(0)
  })

  it("stops when disposed", () => {
    const c = controls({ inertia: true })
    drag(c, 200)
    c.subscription.dispose()
    expect(c.scheduler.holders).toBe(0)
  })
})

describe("attachZoomPan: double-click zoom", () => {
  function tap(c: ReturnType<typeof controls>, x: number, y: number, init?: { shift?: boolean; kind?: string }) {
    c.fire("pointerdown", { x, y, ...init })
    c.wait(40)
    c.fire("pointerup", { x, y, ...init })
  }

  function settle(c: ReturnType<typeof controls>) {
    for (let i = 0; i < 40; i++) c.frame()
  }

  it("zooms in twice as far about the pointer, animated", () => {
    const c = controls({ doubleClickZoom: true })
    const anchor = c.camera.deviceToWorld(new Point(120, 80))
    tap(c, 120, 80)
    c.wait(100)
    tap(c, 120, 80)
    expect(c.camera.animating).toBe(true)
    settle(c)
    expect(c.camera.currentZoom.value).toBeCloseTo(2)
    const after = c.camera.worldToDevice(new Point(anchor.x, anchor.y))
    expect(after.x).toBeCloseTo(120)
    expect(after.y).toBeCloseTo(80)
  })

  it("zooms out with Shift, and double-taps work for touch", () => {
    const c = controls({ doubleClickZoom: { factor: 4 } })
    tap(c, 200, 150, { kind: "touch" })
    c.wait(100)
    tap(c, 205, 150, { kind: "touch" })
    settle(c)
    expect(c.camera.currentZoom.value).toBeCloseTo(4)
    c.wait(1000)
    tap(c, 200, 150, { shift: true })
    c.wait(100)
    tap(c, 200, 150, { shift: true })
    settle(c)
    expect(c.camera.currentZoom.value).toBeCloseTo(1)
  })

  it("ignores taps too far apart in time or space, and drags", () => {
    const c = controls({ doubleClickZoom: true })
    tap(c, 100, 100)
    c.wait(600)
    tap(c, 100, 100)
    tap(c, 300, 200)
    c.wait(50)
    c.fire("pointerdown", { x: 100, y: 100 })
    c.wait(20)
    c.fire("pointermove", { x: 140, y: 100 })
    c.fire("pointerup", { x: 140, y: 100 })
    settle(c)
    expect(c.camera.currentZoom.value).toBe(1)
  })

  it("respects maxZoom", () => {
    const c = controls({ doubleClickZoom: true, maxZoom: 1.5 })
    tap(c, 100, 100)
    c.wait(100)
    tap(c, 100, 100)
    settle(c)
    expect(c.camera.currentZoom.value).toBeCloseTo(1.5)
  })

  it("is off by default", () => {
    const c = controls()
    tap(c, 100, 100)
    c.wait(100)
    tap(c, 100, 100)
    settle(c)
    expect(c.camera.currentZoom.value).toBe(1)
  })
})

describe("attachZoomPan: shouldPanStart", () => {
  it("gets the pressed point in world units, to hit-test content with", () => {
    const worlds: Point[] = []
    const c = controls({ shouldPanStart: (_, world) => (worlds.push(world), world.x > 150) })
    c.camera.zoomTo(2)
    c.fire("pointerdown", { x: 100, y: 60 })
    c.fire("pointermove", { x: 140, y: 60 })
    c.fire("pointerup", { x: 140, y: 60 })
    // At zoom 2 about the origin, CSS pixel (100, 60) is world (50, 30): left to someone else.
    expect(worlds[0].x).toBeCloseTo(50)
    expect(worlds[0].y).toBeCloseTo(30)
    expect(c.camera.matrix.e).toBe(0)
    c.fire("pointerdown", { x: 400, y: 60 })
    c.fire("pointermove", { x: 420, y: 60 })
    expect(c.camera.matrix.e).toBe(20)
  })
})
