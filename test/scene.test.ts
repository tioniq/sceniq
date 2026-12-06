// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { ViewBox } from "../src/layouts/view-box"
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

function pointer(type: string, init: { id?: number; x: number; y: number; primary?: boolean; kind?: string }) {
  return new PointerEvent(type, {
    pointerId: init.id ?? 1,
    clientX: init.x,
    clientY: init.y,
    button: 0,
    isPrimary: init.primary ?? true,
    pointerType: init.kind ?? "mouse",
    cancelable: true,
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function setup() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  element.setPointerCapture = () => {}
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect)
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const surface = scene.createSurface()
  const layer = surface.createLayer(0)
  let clicks = 0
  const view = new View({
    viewBox: ViewBox.strictSize(new Size(100, 100)),
    location: new Point(50, 50),
    onClick: () => clicks++,
  })
  layer.add(view)
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  return { element, scene, view, flush, clicks: () => clicks }
}

describe("Scene input", () => {
  it("hovers a view under the mouse and leaves it when the mouse moves off", () => {
    const { element, view } = setup()
    element.dispatchEvent(pointer("pointermove", { x: 100, y: 100 }))
    expect(view.hovered.value).toBe(true)
    element.dispatchEvent(pointer("pointermove", { x: 300, y: 250 }))
    expect(view.hovered.value).toBe(false)
  })

  it("clicks a view with a tap", () => {
    const { element, clicks } = setup()
    element.dispatchEvent(pointer("pointerdown", { x: 100, y: 100, kind: "touch" }))
    element.dispatchEvent(pointer("pointerup", { x: 100, y: 100, kind: "touch" }))
    expect(clicks()).toBe(1)
  })

  it("cancels a press when a second finger starts a pinch", () => {
    const { element, view, clicks } = setup()
    element.dispatchEvent(pointer("pointerdown", { id: 1, x: 100, y: 100, kind: "touch" }))
    expect(view.pressed.value).toBe(true)
    element.dispatchEvent(pointer("pointerdown", { id: 2, x: 120, y: 100, kind: "touch", primary: false }))
    expect(view.pressed.value).toBe(false)
    element.dispatchEvent(pointer("pointerup", { id: 2, x: 120, y: 100, kind: "touch", primary: false }))
    element.dispatchEvent(pointer("pointerup", { id: 1, x: 100, y: 100, kind: "touch" }))
    expect(clicks()).toBe(0)
  })

  it("sets touch-action so touch gestures reach the scene, and lets it be opted out", () => {
    const { element } = setup()
    expect(element.style.touchAction).toBe("none")
    const other = document.createElement("canvas")
    other.style.touchAction = "pan-y"
    const scene = new Scene(other.getContext("2d")!, { touchAction: null, scheduler: new FrameScheduler({ requestFrame: () => {} }) })
    expect(other.style.touchAction).toBe("pan-y")
    scene.dispose()
  })

  it("stops listening once disposed", () => {
    const { element, scene, view } = setup()
    scene.dispose()
    element.dispatchEvent(pointer("pointermove", { x: 100, y: 100 }))
    expect(view.hovered.value).toBe(false)
  })
})
