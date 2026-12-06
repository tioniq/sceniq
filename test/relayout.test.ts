// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Size } from "../src/geo/size"
import { relayoutAllViews } from "../src/layout-epoch"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const noop = () => {}
  return {
    canvas,
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
    save: noop,
    restore: noop,
    clearRect: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
}

class Counting extends View {
  draws = 0
  protected override doDraw(): void {
    this.draws++
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

function setup() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 200 })
  Object.defineProperty(element, "offsetHeight", { value: 100 })
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const view = new Counting({ size: new Size(10, 10) })
  scene.createSurface().createLayer().add(view)
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  return { scene, view, flush, frames }
}

describe("relayout", () => {
  it("repaints every layer on the next frame when views must lay out again", () => {
    const { scene, view, flush, frames } = setup()
    expect(view.draws).toBe(1)
    relayoutAllViews()
    expect(frames.length).toBe(1)
    flush()
    expect(view.draws).toBe(2)
    scene.dispose()
  })

  it("repaints when the document finishes loading a font", () => {
    const fonts = new EventTarget()
    const descriptor = Object.getOwnPropertyDescriptor(document, "fonts")
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true })
    try {
      const { scene, view, flush } = setup()
      fonts.dispatchEvent(new Event("loadingdone"))
      flush()
      expect(view.draws).toBe(2)
      scene.dispose()
    } finally {
      if (descriptor) Object.defineProperty(document, "fonts", descriptor)
      else delete (document as { fonts?: unknown }).fonts
    }
  })
})

describe("scenes sharing a scheduler", () => {
  it("a scene in which nothing changed does not composite while another one animates", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return fakeContext(this)
    } as never)
    const frames: (() => void)[] = []
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const make = () => {
      const element = document.createElement("canvas")
      Object.defineProperty(element, "offsetWidth", { value: 200 })
      Object.defineProperty(element, "offsetHeight", { value: 100 })
      const scene = new Scene(element.getContext("2d")!, { scheduler })
      const view = new Counting({ size: new Size(10, 10) })
      const surface = scene.createSurface()
      surface.createLayer().add(view)
      let composites = 0
      scene.onFrame.subscribe(() => composites++)
      return { scene, view, surface, composites: () => composites }
    }
    const a = make()
    const b = make()
    for (let i = 0; i < 5 && frames.length > 0; i++) frames.shift()!()
    const before = b.composites()
    a.surface.animate(progress => {
      a.view.location = a.view.location.value.shift(progress, 0)
    }, 50)
    for (let i = 0; i < 5 && frames.length > 0; i++) frames.shift()!()
    expect(a.composites()).toBeGreaterThan(1)
    expect(b.composites()).toBe(before)
    a.scene.dispose()
    b.scene.dispose()
  })
})
