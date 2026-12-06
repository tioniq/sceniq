// @vitest-environment happy-dom
import { describe, expect, it } from "vitest"
import { Camera } from "../src/camera"
import { Point } from "../src/geo/point"
import { isTrackpadPinch, pinchStep, wheelDeltaPixels, wheelZoomFactor } from "../src/input/gestures"

describe("pinchStep", () => {
  it("reads spreading fingers as a zoom about their midpoint", () => {
    const step = pinchStep(new Point(90, 100), new Point(110, 100), new Point(80, 100), new Point(120, 100))
    expect(step.scale).toBeCloseTo(2)
    expect(step.anchor.equals(new Point(100, 100))).toBe(true)
    expect(step.translation.isZero).toBe(true)
  })

  it("reads fingers moving together as a pan", () => {
    const step = pinchStep(new Point(0, 0), new Point(10, 0), new Point(5, 7), new Point(15, 7))
    expect(step.scale).toBeCloseTo(1)
    expect(step.translation.equals(new Point(5, 7))).toBe(true)
  })

  it("gives no zoom when the fingers touch", () => {
    const step = pinchStep(new Point(3, 3), new Point(3, 3), new Point(3, 3), new Point(5, 5))
    expect(step.scale).toBe(1)
  })

  it("keeps the content under both fingers when applied to a camera the way zoom-pan does", () => {
    const context = { canvas: { width: 400, height: 300 }, getTransform: () => new DOMMatrix() }
    const camera = new Camera(context as unknown as CanvasRenderingContext2D)
    camera.pan(new Point(13, -7))
    camera.zoom(1.5, new Point(40, 40))
    const fromA = new Point(100, 120)
    const fromB = new Point(180, 90)
    const toA = new Point(60, 150)
    const toB = new Point(230, 70)
    const worldA = camera.cssToWorld(fromA)
    const worldB = camera.cssToWorld(fromB)
    const step = pinchStep(fromA, fromB, toA, toB)
    camera.zoom(step.scale, camera.cssToWorld(step.anchor))
    camera.pan(step.translation.divide(camera.currentZoom.value))
    // Without rotation, two fingers fix scale and translation; each finger stays within the rotation error.
    const midWorld = new Point((worldA.x + worldB.x) / 2, (worldA.y + worldB.y) / 2)
    const midScreen = camera.worldToDevice(new Point(midWorld.x, midWorld.y))
    expect(midScreen.x).toBeCloseTo((toA.x + toB.x) / 2, 6)
    expect(midScreen.y).toBeCloseTo((toA.y + toB.y) / 2, 6)
    const spanScreen = camera.worldToDevice(new Point(worldA.x, worldA.y)).distance(camera.worldToDevice(new Point(worldB.x, worldB.y)))
    expect(spanScreen).toBeCloseTo(toA.distance(toB), 6)
  })
})

describe("wheel zoom", () => {
  it("converts line and page deltas to pixels", () => {
    expect(wheelDeltaPixels(3, 0)).toBe(3)
    expect(wheelDeltaPixels(3, 1)).toBe(48)
    expect(wheelDeltaPixels(1, 2)).toBe(800)
  })

  it("zooms out for a wheel down, in for a wheel up, symmetrically", () => {
    const down = wheelZoomFactor({ ctrlKey: false, deltaMode: 0, delta: new Point(0, 100) })
    const up = wheelZoomFactor({ ctrlKey: false, deltaMode: 0, delta: new Point(0, -100) })
    expect(down).toBeLessThan(1)
    expect(up).toBeGreaterThan(1)
    expect(down * up).toBeCloseTo(1)
  })

  it("boosts trackpad pinches, which arrive as Ctrl+wheel with fractional deltas", () => {
    const pinch = { ctrlKey: true, deltaMode: 0, delta: new Point(0, 2.5) }
    const mouse = { ctrlKey: true, deltaMode: 0, delta: new Point(0, 100) }
    expect(isTrackpadPinch(pinch)).toBe(true)
    expect(isTrackpadPinch(mouse)).toBe(false)
    expect(wheelZoomFactor(pinch)).toBeCloseTo(2 ** (-2.5 * 0.002 * 10))
    expect(wheelZoomFactor(pinch, { pinchBoost: 1, speed: 0.01 })).toBeCloseTo(2 ** -0.025)
  })
})
