// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { BackgroundBlur } from "../src/drawables/blur/background-blur"
import { Size } from "../src/geo/size"
import { Surface } from "../src/surface"
import { FrameScheduler } from "../src/update/scheduler"

afterEach(() => {
  vi.restoreAllMocks()
})

describe("BackgroundBlur.fromCanvas", () => {
  it("follows the camera only while the blur is in a layer", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return { canvas: this, getTransform: () => new DOMMatrix(), setTransform() {} } as unknown as CanvasRenderingContext2D
    } as never)
    const surface = new Surface({ scheduler: new FrameScheduler({ requestFrame: () => {} }) })
    const live: boolean[] = []
    const subscribe = surface.camera.onMatrixChanged.subscribe.bind(surface.camera.onMatrixChanged)
    vi.spyOn(surface.camera.onMatrixChanged, "subscribe").mockImplementation(callback => {
      const subscription = subscribe(callback)
      const index = live.push(true) - 1
      return { dispose: () => { live[index] = false; subscription.dispose() } } as never
    })
    const blur = BackgroundBlur.fromCanvas(surface, new Size(10, 10), 4)
    expect(live.filter(Boolean)).toHaveLength(0)
    const subscription = blur.onChanged.subscribe(() => {})
    expect(live.filter(Boolean)).toHaveLength(1)
    subscription.dispose()
    expect(live.filter(Boolean)).toHaveLength(0)
    surface.dispose()
  })
})
