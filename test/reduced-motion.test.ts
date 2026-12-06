// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { tween } from "../src/animation/tween"
import { Camera } from "../src/camera"
import { Point } from "../src/geo/point"
import { FrameScheduler } from "../src/update/scheduler"

afterEach(() => {
  vi.unstubAllGlobals()
})

function reduceMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query.includes("reduced-motion"), addEventListener() {} }))
}

const scheduler = new FrameScheduler({ requestFrame: () => {} })

describe("prefers-reduced-motion", () => {
  it("a tween jumps to its end, unless told to ignore it", () => {
    reduceMotion(true)
    const value = createVar(0)
    tween(value, 10, { duration: 500, scheduler })
    expect(value.value).toBe(10)
    const other = createVar(0)
    tween(other, 10, { duration: 500, scheduler, ignoreReducedMotion: true })
    expect(other.value).toBeLessThan(10)
  })

  it("a camera flight jumps to its end", () => {
    reduceMotion(true)
    const camera = new Camera({ canvas: { width: 800, height: 600 }, getTransform: () => new DOMMatrix() } as unknown as CanvasRenderingContext2D, { scheduler })
    camera.flyTo(new Point(1000, 1000), 2, { duration: 800 })
    expect(camera.currentZoom.value).toBeCloseTo(2)
    expect(camera.animating).toBe(false)
  })

  it("animates as usual otherwise", () => {
    reduceMotion(false)
    const value = createVar(0)
    tween(value, 10, { duration: 500, scheduler })
    expect(value.value).toBeLessThan(10)
  })
})
