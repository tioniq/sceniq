// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"

type DrawCall = { width: number; height: number; imageWidth: number; imageHeight: number }

function fakeContext(canvas: HTMLCanvasElement, calls: DrawCall[]): CanvasRenderingContext2D {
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
    drawImage: (image: HTMLCanvasElement, _x: number, _y: number, width?: number, height?: number) => {
      calls.push({ width: width ?? image.width, height: height ?? image.height, imageWidth: image.width, imageHeight: image.height })
    },
  } as unknown as CanvasRenderingContext2D
}

/** A ResizeObserver the test drives: `resize` reports a content box (and a device-pixel box, if given). */
function fakeResizeObserver() {
  let callback: ResizeObserverCallback | null = null
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(cb: ResizeObserverCallback) {
        callback = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  return (css: Size, device?: Size) => {
    const entry = {
      contentBoxSize: [{ inlineSize: css.width, blockSize: css.height }],
      devicePixelContentBoxSize: device ? [{ inlineSize: device.width, blockSize: device.height }] : undefined,
    }
    callback?.([entry as unknown as ResizeObserverEntry], {} as ResizeObserver)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup(dpr: number, element = document.createElement("canvas")) {
  vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(dpr)
  const resize = fakeResizeObserver()
  const calls: DrawCall[] = []
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this, this === element ? calls : [])
  } as never)
  Object.defineProperty(element, "offsetWidth", { value: 333, configurable: true })
  Object.defineProperty(element, "offsetHeight", { value: 201, configurable: true })
  const scene = new Scene(element.getContext("2d")!, { scheduler: new FrameScheduler({ requestFrame: () => {} }) })
  const surface = scene.createSurface()
  surface.createLayer().add(new View({ size: new Size(10, 10) }))
  return { element, scene, surface, resize, calls }
}

describe("fractional device pixel ratio", () => {
  it("sizes the canvas and its surfaces to the same whole pixels and composites without scaling, also after a resize", () => {
    const { element, scene, surface, resize, calls } = setup(1.25)
    expect(scene.size.value).toEqual(new Size(416, 251))
    expect(element.width).toBe(416)
    expect(surface.size.value).toEqual(new Size(416, 251))

    calls.length = 0
    resize(new Size(400.8, 201))
    expect(element.width).toBe(501)
    // The frame drawn on resize already has the resized surface, drawn one to one.
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) {
      expect(call.imageWidth).toBe(501)
      expect(call.width).toBe(call.imageWidth)
      expect(call.height).toBe(call.imageHeight)
    }
    scene.dispose()
  })

  it("takes the device-pixel size the browser reports", () => {
    const { element, scene, resize } = setup(1.5)
    resize(new Size(333.33, 201), new Size(500, 302))
    expect(element.width).toBe(500)
    expect(element.height).toBe(302)
    scene.dispose()
  })
})

describe("canvas with border and padding", () => {
  it("sizes the bitmap to the content box and maps pointers from it", () => {
    const element = document.createElement("canvas")
    element.style.padding = "10px"
    element.style.border = "2px solid"
    document.body.appendChild(element)
    const { scene } = setup(1, element)
    expect(element.width).toBe(333 - 24)
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 333, height: 201 } as DOMRect)
    Object.defineProperty(element, "clientLeft", { value: 2 })
    Object.defineProperty(element, "clientTop", { value: 2 })
    const positions: Point[] = []
    scene.pointerObserver.onPointerMove.subscribe(event => positions.push(event.viewportPosition))
    element.dispatchEvent(new PointerEvent("pointermove", { clientX: 12, clientY: 22, pointerId: 1 }))
    expect(positions).toEqual([new Point(0, 10)])
    scene.dispose()
  })
})
