// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { describe, expect, it } from "vitest"
import { Camera, createMinMaxZoomInterceptor } from "../src/camera"
import { Point } from "../src/geo/point"
import { FrameScheduler } from "../src/update/scheduler"

function fakeContext(width = 800, height = 600): CanvasRenderingContext2D {
  return { canvas: { width, height }, getTransform: () => new DOMMatrix() } as unknown as CanvasRenderingContext2D
}

function expectPoint(actual: Point, expected: Point, digits = 6) {
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
}

describe("Camera", () => {
  it("maps world to screen and back", () => {
    const camera = new Camera(fakeContext())
    camera.pan(new Point(30, -10))
    camera.zoom(2.5, new Point(100, 100))
    const world = new Point(123.4, -56.7)
    const screen = camera.worldToDevice(new Point(world.x, world.y))
    expectPoint(camera.deviceToWorld(new Point(screen.x, screen.y)), world)
  })

  it("keeps the zoom anchor where it is on screen", () => {
    const camera = new Camera(fakeContext())
    camera.pan(new Point(-40, 25))
    const anchor = new Point(200, 150)
    const before = camera.worldToDevice(new Point(anchor.x, anchor.y))
    camera.zoom(3, anchor)
    expectPoint(camera.worldToDevice(new Point(anchor.x, anchor.y)), before)
    expect(camera.currentZoom.value).toBeCloseTo(3)
  })

  it("zooms to an absolute value", () => {
    const camera = new Camera(fakeContext())
    camera.zoom(2)
    camera.zoomTo(0.5)
    expect(camera.currentZoom.value).toBeCloseTo(0.5)
    expect(camera.matrix.a).toBeCloseTo(0.5)
  })

  it("pans in world units, so a pan at zoom 2 moves the screen twice as far", () => {
    const camera = new Camera(fakeContext())
    camera.zoom(2)
    const before = camera.worldToDevice(new Point(0, 0))
    camera.pan(new Point(10, 0))
    expect(camera.worldToDevice(new Point(0, 0)).x - before.x).toBeCloseTo(20)
  })

  it("centres the screen on a world point", () => {
    const camera = new Camera(fakeContext(800, 600))
    camera.zoom(4)
    camera.panCenterTo(new Point(1000, -500))
    expectPoint(camera.getScreenCenterWorld(), new Point(1000, -500))
  })

  it("includes the device pixel ratio, so CSS pixels convert through screenToWorldScaled", () => {
    const dpr = createVar(2)
    const camera = new Camera(fakeContext(), { dpr })
    expect(camera.matrix.a).toBe(2)
    // A pointer at CSS (50, 50) is at device (100, 100), which is world (50, 50) at zoom 1.
    expectPoint(camera.cssToWorld(new Point(50, 50)), new Point(50, 50))
    dpr.value = 3
    expect(camera.matrix.a).toBe(3)
  })

  it("stops following the device pixel ratio once disposed", () => {
    const dpr = createVar(1)
    const camera = new Camera(fakeContext(), { dpr })
    camera.dispose()
    dpr.value = 2
    expect(camera.matrix.a).toBe(1)
  })

  it("limits zoom with a min/max interceptor", () => {
    const camera = new Camera(fakeContext())
    camera.addZoomInterceptor(createMinMaxZoomInterceptor(0.5, 4))
    camera.zoom(10)
    expect(camera.currentZoom.value).toBeCloseTo(4)
    expect(camera.zoom(2)).toBe(false)
    camera.zoom(0.01)
    expect(camera.currentZoom.value).toBeCloseTo(0.5)
  })

  it("animates on its scheduler and ends exactly at the target", () => {
    let frames: (() => void)[] = []
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const camera = new Camera(fakeContext(), { scheduler })
    let finished = false
    camera.zoomToAnimated(2, { duration: 0, onFinished: () => (finished = true) })
    for (let i = 0; i < 5 && frames.length > 0; i++) {
      const due = frames
      frames = []
      for (const frame of due) frame()
    }
    expect(finished).toBe(true)
    expect(camera.currentZoom.value).toBeCloseTo(2)
    expect(scheduler.holders).toBe(0)
  })
})

describe("Camera zoom semantics", () => {
  it("currentZoom never includes the device pixel ratio, whichever way the camera was zoomed", () => {
    const camera = new Camera(fakeContext(), { dpr: createVar(2) })
    expect(camera.currentZoom.value).toBe(1)
    expect(camera.matrix.a).toBe(2)
    camera.setMatrix(new DOMMatrix([6, 0, 0, 6, 10, 20]))
    expect(camera.currentZoom.value).toBeCloseTo(3)
    camera.zoom(2)
    expect(camera.currentZoom.value).toBeCloseTo(6)
    camera.zoomTo(1.5)
    expect(camera.currentZoom.value).toBeCloseTo(1.5)
    expect(camera.matrix.a).toBeCloseTo(3)
  })

  it("setMatrix without zoom limits takes the matrix exactly, at any zoom", () => {
    const camera = new Camera(fakeContext(), { dpr: createVar(2) })
    for (const scale of [0.1, 1 / 3, 7.3, 1234.5678]) {
      const matrix = new DOMMatrix([scale, 0, 0, scale, -1234.567 * scale, -89.1 * scale])
      camera.setMatrix(matrix)
      expect([camera.matrix.a, camera.matrix.e, camera.matrix.f]).toEqual([matrix.a, matrix.e, matrix.f])
    }
  })

  it("keeps currentZoom when the device pixel ratio changes", () => {
    const dpr = createVar(1)
    const camera = new Camera(fakeContext(), { dpr })
    camera.zoom(2)
    dpr.value = 1.5
    expect(camera.currentZoom.value).toBeCloseTo(2)
    expect(camera.matrix.a).toBeCloseTo(3)
  })

  it("zoomTo and setMatrix respect the zoom limits", () => {
    const camera = new Camera(fakeContext(), { dpr: createVar(2) })
    camera.addZoomInterceptor(createMinMaxZoomInterceptor(0.5, 4))
    camera.zoomTo(10)
    expect(camera.currentZoom.value).toBeCloseTo(4)
    camera.zoomTo(0.1)
    expect(camera.currentZoom.value).toBeCloseTo(0.5)
    camera.setMatrix(new DOMMatrix([20, 0, 0, 20, 0, 0]))
    expect(camera.currentZoom.value).toBeCloseTo(4)
    camera.setMatrix(new DOMMatrix([0.2, 0, 0, 0.2, 0, 0]))
    expect(camera.currentZoom.value).toBeCloseTo(0.5)
    // Within the limits a matrix is taken as it is.
    camera.setMatrix(new DOMMatrix([4, 0, 0, 4, 7, 9]))
    expect(camera.currentZoom.value).toBeCloseTo(2)
    expect(camera.matrix.e).toBe(7)
  })

  it("an animated zoom stops at the limit", () => {
    let frames: (() => void)[] = []
    let time = 0
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const camera = new Camera(fakeContext(), { scheduler })
    camera.addZoomInterceptor(createMinMaxZoomInterceptor(undefined, 3))
    const now = performance.now
    performance.now = () => time
    try {
      camera.zoomToAnimated(10, { duration: 100 })
      for (let i = 0; i < 20 && frames.length > 0; i++) {
        time += 10
        const due = frames
        frames = []
        for (const frame of due) frame()
      }
    } finally {
      performance.now = now
    }
    expect(camera.currentZoom.value).toBeCloseTo(3)
  })
})

describe("Camera inverse matrix", () => {
  it("is reused until the matrix changes", () => {
    const camera = new Camera(fakeContext())
    const first = camera.inverseMatrix
    expect(camera.inverseMatrix).toBe(first)
    camera.pan(new Point(10, 0))
    expect(camera.inverseMatrix).not.toBe(first)
    expect(camera.deviceToWorld(new Point(10, 0)).x).toBeCloseTo(0)
    camera.zoom(2)
    expect(camera.deviceToWorld(new Point(30, 0)).x).toBeCloseTo(10)
  })
})
