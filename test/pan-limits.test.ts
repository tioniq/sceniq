// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Camera, createBoundsPanInterceptor } from "../src/camera"
import { Point } from "../src/geo/point"
import { RectBounds } from "../src/graphics/rect-bounds"
import { KeyboardObserver } from "../src/input/keyboard-observer"
import { PointerObserver } from "../src/input/pointer-observer"
import type { Scene } from "../src/scene"
import type { Surface } from "../src/surface"
import { FrameScheduler } from "../src/update/scheduler"
import { attachZoomPan } from "../src/zoom-pan"

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function fakeContext(width = 800, height = 600): CanvasRenderingContext2D {
  return { canvas: { width, height }, getTransform: () => new DOMMatrix() } as unknown as CanvasRenderingContext2D
}

/** The content's box on screen, in device pixels. */
function onScreen(camera: Camera, rect: RectBounds) {
  const a = camera.worldToDevice(new Point(rect.x, rect.y))
  const b = camera.worldToDevice(new Point(rect.x + rect.width, rect.y + rect.height))
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y }
}

const content = new RectBounds(0, 0, 400, 300)

describe("pan interceptors", () => {
  it("keep content that fits wholly on screen by default", () => {
    const camera = new Camera(fakeContext())
    camera.addPanInterceptor(createBoundsPanInterceptor(content))
    expect(camera.pan(new Point(-100, 0))).toBe(false)
    camera.pan(new Point(1000, 1000))
    expect(onScreen(camera, content)).toEqual({ x0: 400, y0: 300, x1: 800, y1: 600 })
  })

  it("keep content larger than the screen covering it", () => {
    const camera = new Camera(fakeContext())
    camera.addPanInterceptor(createBoundsPanInterceptor(content))
    camera.zoomTo(4)
    camera.pan(new Point(100, 100))
    const box = onScreen(camera, content)
    expect(box.x0).toBe(0)
    expect(box.y0).toBe(0)
    camera.pan(new Point(-10000, -10000))
    const far = onScreen(camera, content)
    expect(far.x1).toBe(800)
    expect(far.y1).toBe(600)
  })

  it("let content go off screen as far as keepInView allows, in CSS pixels", () => {
    const dpr = createVar(2)
    const camera = new Camera(fakeContext(), { dpr })
    camera.addPanInterceptor(createBoundsPanInterceptor(content, 40))
    camera.pan(new Point(-10000, 0))
    // 40 CSS pixels are 80 device pixels.
    expect(onScreen(camera, content).x1).toBe(80)
    camera.pan(new Point(20000, 0))
    expect(onScreen(camera, content).x0).toBe(800 - 80)
  })

  it("hold every zoom, setMatrix and flight end to the limit", () => {
    const scheduler = new FrameScheduler({ requestFrame: () => {} })
    const camera = new Camera(fakeContext(), { scheduler })
    camera.addPanInterceptor(createBoundsPanInterceptor(content, 50))
    camera.setMatrix(new DOMMatrix([1, 0, 0, 1, 5000, 0]))
    expect(onScreen(camera, content).x0).toBe(750)
    camera.zoom(0.5, new Point(-3000, 0))
    expect(onScreen(camera, content).x0).toBeLessThanOrEqual(750)
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }))
    camera.flyTo(new Point(-5000, -5000), 1)
    vi.unstubAllGlobals()
    // Looking far up and left: the content keeps 50 pixels in at the bottom right.
    const box = onScreen(camera, content)
    expect(box.x0).toBe(750)
    expect(box.y0).toBe(550)
  })

  it("keep every step of an animated flight within the limit, and let it finish", () => {
    let time = 0
    const frames: (() => void)[] = []
    vi.spyOn(performance, "now").mockImplementation(() => time)
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const camera = new Camera(fakeContext(), { scheduler })
    camera.addPanInterceptor(createBoundsPanInterceptor(content, 50))
    const lefts: number[] = []
    camera.onMatrixChanged.subscribe(() => lefts.push(onScreen(camera, content).x0))
    camera.flyTo(new Point(-5000, 150), 2, { duration: 300 })
    for (let i = 0; i < 40 && camera.animating; i++) {
      time += 16
      frames.shift()?.()
    }
    expect(camera.animating).toBe(false)
    expect(lefts.length).toBeGreaterThan(5)
    for (const left of lefts) expect(left).toBeLessThanOrEqual(750)
    expect(onScreen(camera, content).x0).toBe(750)
    expect(camera.currentZoom.value).toBeCloseTo(2)
  })

  it("apply at once, follow a changed limit when asked, and stop when removed", () => {
    const camera = new Camera(fakeContext())
    camera.pan(new Point(5000, 0))
    const bounds = createVar<RectBounds | null>(content)
    const changes: number[] = []
    camera.onMatrixChanged.subscribe(m => changes.push(m.e))
    const limit = camera.addPanInterceptor(createBoundsPanInterceptor(bounds))
    expect(onScreen(camera, content).x1).toBe(800)
    bounds.value = new RectBounds(-1000, 0, 100, 100)
    expect(camera.applyPanLimits()).toBe(true)
    expect(camera.applyPanLimits()).toBe(false)
    expect(changes).toHaveLength(2)
    bounds.value = null
    expect(camera.pan(new Point(5000, 0))).toBe(true)
    bounds.value = content
    limit.dispose()
    expect(camera.applyPanLimits()).toBe(false)
  })
})

describe("attachZoomPan bounds", () => {
  function controls(bounds: RectBounds | ReturnType<typeof createVar<RectBounds | null>>, keepInView?: number) {
    const canvas = document.createElement("canvas")
    document.body.appendChild(canvas)
    canvas.setPointerCapture = () => {}
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600, x: 0, y: 0, toJSON() {} } as DOMRect)
    let time = 1000
    let frames: (() => void)[] = []
    vi.spyOn(performance, "now").mockImplementation(() => time)
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const camera = new Camera(fakeContext(), { scheduler })
    const scene = { pointerObserver: new PointerObserver(canvas), keyboardObserver: new KeyboardObserver(canvas) } as unknown as Scene
    const subscription = attachZoomPan(scene, { camera } as unknown as Surface, { now: () => time, inertia: true, bounds, keepInView })
    const fire = (type: string, x: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 100, button: 0, isPrimary: true, pointerType: "mouse", bubbles: true }))
    const frame = () => {
      time += 16
      const due = frames
      frames = []
      for (const run of due) run()
    }
    const drag = (to: number) => {
      fire("pointerdown", 100)
      for (let x = 100 + 40; x <= to; x += 40) {
        time += 10
        fire("pointermove", x)
      }
      fire("pointerup", to)
    }
    return { camera, scheduler, subscription, frame, drag }
  }

  it("holds drags and glides at the edge, and the glide stops there", () => {
    const c = controls(content, 100)
    c.drag(900)
    expect(onScreen(c.camera, content).x0).toBe(700)
    for (let i = 0; i < 5; i++) c.frame()
    expect(onScreen(c.camera, content).x0).toBe(700)
    expect(c.scheduler.holders).toBe(0)
  })

  it("follows changed bounds, and lets go when disposed", () => {
    const bounds = createVar<RectBounds | null>(content)
    const c = controls(bounds, 100)
    c.drag(900)
    bounds.value = new RectBounds(0, 0, 200, 300)
    expect(onScreen(c.camera, bounds.value).x0).toBe(700)
    c.subscription.dispose()
    expect(c.camera.pan(new Point(50, 0))).toBe(true)
    expect(onScreen(c.camera, bounds.value).x0).toBe(750)
  })
})
