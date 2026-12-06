// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Camera, createMinMaxZoomInterceptor } from "../src/camera"
import { Point } from "../src/geo/point"
import { RectBounds } from "../src/graphics/rect-bounds"
import { FrameScheduler } from "../src/update/scheduler"

afterEach(() => vi.restoreAllMocks())

function fakeContext(width = 800, height = 600): CanvasRenderingContext2D {
  return { canvas: { width, height }, getTransform: () => new DOMMatrix() } as unknown as CanvasRenderingContext2D
}

/** A camera on a hand-driven scheduler and clock. */
function driven(dpr = 1) {
  let frames: (() => void)[] = []
  let time = 0
  vi.spyOn(performance, "now").mockImplementation(() => time)
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const camera = new Camera(fakeContext(800 * dpr, 600 * dpr), { scheduler, dpr: createVar(dpr) })
  const advance = (ms: number) => {
    time += ms
    const due = frames
    frames = []
    for (const frame of due) frame()
  }
  return { camera, scheduler, advance }
}

describe("Camera.fitBounds", () => {
  it("fits a rectangle to the screen and centres it", () => {
    const camera = new Camera(fakeContext(800, 600))
    camera.fitBounds(new RectBounds(1000, 1000, 400, 100))
    // 800 / 400 = 2 and 600 / 100 = 6: the width decides.
    expect(camera.currentZoom.value).toBeCloseTo(2)
    const center = camera.getScreenCenterWorld()
    expect(center.x).toBeCloseTo(1200)
    expect(center.y).toBeCloseTo(1050)
  })

  it("keeps padding clear, uneven padding included", () => {
    const camera = new Camera(fakeContext(800, 600))
    camera.fitBounds(new RectBounds(0, 0, 100, 100), { padding: { left: 200, top: 0, right: 0, bottom: 0 } })
    // The free area is 600 × 600: zoom 6, the rectangle spanning x 200..800 on screen.
    expect(camera.currentZoom.value).toBeCloseTo(6)
    expect(camera.worldToDevice(new Point(0, 0)).x).toBeCloseTo(200)
    expect(camera.worldToDevice(new Point(100, 100)).x).toBeCloseTo(800)
    expect(camera.worldToDevice(new Point(100, 100)).y).toBeCloseTo(600)
  })

  it("works in CSS pixels whatever the device pixel ratio", () => {
    const { camera } = driven(2)
    camera.fitBounds(new RectBounds(0, 0, 400, 300), { padding: 0 })
    expect(camera.currentZoom.value).toBeCloseTo(2)
  })

  it("stays within the zoom limits and maxZoom", () => {
    const camera = new Camera(fakeContext(800, 600))
    camera.addZoomInterceptor(createMinMaxZoomInterceptor(0.5, 4))
    camera.fitBounds(new RectBounds(0, 0, 10, 10))
    expect(camera.currentZoom.value).toBeCloseTo(4)
    camera.fitBounds(new RectBounds(0, 0, 10, 10), { maxZoom: 3 })
    expect(camera.currentZoom.value).toBeCloseTo(3)
    camera.fitBounds(new RectBounds(0, 0, 1e6, 1e6))
    expect(camera.currentZoom.value).toBeCloseTo(0.5)
  })

  it("centres a single point without changing the zoom", () => {
    const camera = new Camera(fakeContext(800, 600))
    camera.zoomTo(1.5)
    camera.fitBounds(new RectBounds(50, 60, 0, 0))
    expect(camera.currentZoom.value).toBeCloseTo(1.5)
    expect(camera.getScreenCenterWorld().x).toBeCloseTo(50)
  })

  it("flies there when animated, with the zoom changing evenly", () => {
    const { camera, advance, scheduler } = driven()
    camera.fitBounds(new RectBounds(0, 0, 200, 150), { animate: { duration: 100 } })
    expect(camera.animating).toBe(true)
    advance(50)
    // Halfway from zoom 1 to zoom 4 by the same factor each frame is zoom 2.
    expect(camera.currentZoom.value).toBeCloseTo(2)
    advance(60)
    expect(camera.currentZoom.value).toBeCloseTo(4)
    expect(camera.getScreenCenterWorld().x).toBeCloseTo(100)
    expect(camera.animating).toBe(false)
    expect(scheduler.holders).toBe(0)
  })
})

describe("Camera animations", () => {
  it("lets a new animation take over from the running one", () => {
    const { camera, advance, scheduler } = driven()
    camera.flyTo(new Point(1000, 0), 1, { duration: 100 })
    advance(50)
    camera.flyTo(new Point(0, 0), 1, { duration: 100 })
    advance(200)
    advance(10)
    expect(camera.getScreenCenterWorld().x).toBeCloseTo(0)
    expect(scheduler.holders).toBe(0)
  })

  it("stops where it is", () => {
    const { camera, advance, scheduler } = driven()
    const start = camera.getScreenCenterWorld()
    camera.panCenterToAnimated(new Point(start.x + 100, start.y), { duration: 100 })
    advance(50)
    camera.stopAnimation()
    const stopped = camera.getScreenCenterWorld().x
    advance(100)
    expect(camera.getScreenCenterWorld().x).toBe(stopped)
    expect(stopped).toBeGreaterThan(start.x)
    expect(stopped).toBeLessThan(start.x + 100)
    expect(scheduler.holders).toBe(0)
  })

  it("sets centre and zoom at once", () => {
    const camera = new Camera(fakeContext())
    camera.setView(new Point(10, 20), 3)
    expect(camera.currentZoom.value).toBeCloseTo(3)
    expect(camera.getScreenCenterWorld().x).toBeCloseTo(10)
    expect(camera.getScreenCenterWorld().y).toBeCloseTo(20)
  })
})
