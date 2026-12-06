// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ShapeBatch } from "../src/batch/shape-batch"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View, type ViewClickEvent } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const noop = () => {}
  return new Proxy(
    {
      canvas,
      getTransform: () => DOMMatrix.fromMatrix(transform),
      setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
        transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
      },
      translate: (x: number, y: number) => {
        transform = transform.translate(x, y)
      },
    } as Record<string, unknown>,
    {
      get: (target, key: string) => (key in target ? target[key] : noop),
      set: (target, key: string, value) => {
        target[key] = value
        return true
      },
    },
  ) as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function setup(clickDelay = 0) {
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
  const scene = new Scene(element.getContext("2d")!, { scheduler, clickDelay })
  const layer = scene.createSurface().createLayer()
  const clicks: ViewClickEvent[] = []
  layer.add(new View({ size: new Size(100, 100), location: new Point(0, 0), onClick: event => clicks.push(event) }))
  const batch = new ShapeBatch()
  batch.add({ x: 200, y: 0, width: 100, height: 100, kind: "rect", fill: "#000" })
  const itemClicks: (string | undefined)[] = []
  batch.onItemClick.subscribe(event => itemClicks.push(event.pointerType))
  layer.add(batch)
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  const tap = (x: number, pointerType: string) => {
    const init = { pointerId: 1, clientX: x, clientY: 50, button: 0, isPrimary: true, pointerType, cancelable: true }
    element.dispatchEvent(new PointerEvent("pointerdown", init))
    element.dispatchEvent(new PointerEvent("pointerup", init))
  }
  return { scene, clicks, itemClicks, tap, flush }
}

describe("the pointer type of a click", () => {
  it("is on a view's click event and a batch item's", () => {
    const { clicks, itemClicks, tap, scene } = setup()
    tap(50, "touch")
    tap(50, "pen")
    tap(50, "mouse")
    expect(clicks.map(c => c.pointerType)).toEqual(["touch", "pen", "mouse"])
    tap(250, "touch")
    expect(itemClicks).toEqual(["touch"])
    scene.dispose()
  })

  it("is kept by a click the scene holds back to tell it from a double-click", () => {
    const { clicks, tap, scene } = setup(350)
    tap(50, "pen")
    expect(clicks).toHaveLength(0)
    vi.advanceTimersByTime(400)
    expect(clicks.map(c => c.pointerType)).toEqual(["pen"])
    // A held click delivered early by a press elsewhere keeps its own pointer type.
    tap(50, "touch")
    tap(300, "mouse")
    expect(clicks.map(c => c.pointerType)).toEqual(["pen", "touch"])
    scene.dispose()
  })
})
