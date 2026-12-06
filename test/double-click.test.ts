// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { Scene, type SceneOptions } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"
import { attachZoomPan } from "../src/zoom-pan"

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

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0, isPrimary: true, pointerType: "mouse", cancelable: true })
}

let clock = 0

beforeEach(() => {
  vi.useFakeTimers()
  clock = 0
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function setup(options?: SceneOptions) {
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
  const scene = new Scene(element.getContext("2d")!, { scheduler, ...options })
  const surface = scene.createSurface()
  let clicks = 0
  surface.createLayer().add(new View({ size: new Size(200, 200), location: new Point(0, 0), onClick: () => clicks++ }))
  while (frames.length > 0) frames.shift()!()
  const click = (x: number, y: number, holdMs = 50) => {
    element.dispatchEvent(pointer("pointerdown", x, y))
    clock += holdMs
    vi.advanceTimersByTime(holdMs)
    element.dispatchEvent(pointer("pointerup", x, y))
  }
  const wait = (ms: number) => {
    clock += ms
    vi.advanceTimersByTime(ms)
  }
  return { element, scene, surface, click, wait, clicks: () => clicks }
}

describe("clicks and double-clicks", () => {
  it("delivers clicks at once by default", () => {
    const { click, clicks } = setup()
    click(50, 50)
    expect(clicks()).toBe(1)
  })

  it("with double-click zoom, a single click arrives once the double-click time has passed", () => {
    const { scene, surface, click, wait, clicks } = setup()
    attachZoomPan(scene, surface, { doubleClickZoom: true, now: () => clock })
    click(50, 50)
    expect(clicks()).toBe(0)
    wait(400)
    expect(clicks()).toBe(1)
  })

  it("a double-click zooms and clicks nothing", () => {
    const { scene, surface, click, wait, clicks } = setup()
    attachZoomPan(scene, surface, { doubleClickZoom: true, now: () => clock })
    click(50, 50)
    wait(80)
    click(52, 51)
    expect(surface.camera.animating).toBe(true)
    wait(1000)
    expect(clicks()).toBe(0)
  })

  it("a second click elsewhere delivers the first at once", () => {
    const { scene, surface, click, wait, clicks } = setup()
    attachZoomPan(scene, surface, { doubleClickZoom: true, now: () => clock })
    click(20, 20)
    wait(50)
    click(150, 150)
    expect(clicks()).toBe(1)
    wait(400)
    expect(clicks()).toBe(2)
  })

  it("suppressClicks: false keeps clicks immediate; disposing the controller restores the delay", () => {
    const { scene, surface, click, clicks } = setup()
    attachZoomPan(scene, surface, { doubleClickZoom: { suppressClicks: false } })
    click(50, 50)
    expect(clicks()).toBe(1)
    const controller = attachZoomPan(scene, surface, { doubleClickZoom: true })
    expect(scene.clickDelay).toBeGreaterThan(0)
    controller.dispose()
    expect(scene.clickDelay).toBe(0)
  })

  it("measures the click slop in CSS pixels, whatever the device pixel ratio", () => {
    vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(3)
    const { element, clicks } = setup()
    element.dispatchEvent(pointer("pointerdown", 50, 50))
    element.dispatchEvent(pointer("pointermove", 53, 52))
    element.dispatchEvent(pointer("pointerup", 53, 52))
    expect(clicks()).toBe(1)
  })
})

describe("zoom-pan on a surface placed by rect", () => {
  it("zooms about the pointer inside the surface and leaves events over other surfaces alone", () => {
    const { element, scene, surface: main } = setup()
    const minimap = scene.createSurface({ rect: new RectBounds(300, 0, 100, 100), order: 1 })
    attachZoomPan(scene, main, { wheel: "zoom" })
    attachZoomPan(scene, minimap, { wheel: "zoom" })
    const wheel = (x: number, y: number) => {
      const event = new WheelEvent("wheel", { deltaY: -100, cancelable: true })
      Object.defineProperty(event, "clientX", { value: x })
      Object.defineProperty(event, "clientY", { value: y })
      element.dispatchEvent(event)
    }
    const anchor = minimap.camera.deviceToWorld(new Point(50, 50))
    wheel(350, 50)
    expect(main.camera.currentZoom.value).toBe(1)
    expect(minimap.camera.currentZoom.value).toBeGreaterThan(1)
    const after = minimap.camera.worldToDevice(new Point(anchor.x, anchor.y))
    expect(after.x).toBeCloseTo(50)
    expect(after.y).toBeCloseTo(50)
    wheel(100, 100)
    expect(main.camera.currentZoom.value).toBeGreaterThan(1)
  })
})
