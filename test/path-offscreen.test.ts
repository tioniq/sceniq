// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { PathView } from "../src/drawables/shape/path"
import { cubicPath } from "../src/geo/path"
import { Point } from "../src/geo/point"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"

/** A context that keeps its transform and counts every other call by name. */
function countingContext(canvas: HTMLCanvasElement, calls: Map<string, number>): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const stack: DOMMatrix[] = []
  const own: Record<string, unknown> = {
    canvas,
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
    scale: (x: number, y: number) => {
      transform = transform.scale(x, y)
    },
    save: () => stack.push(transform),
    restore: () => {
      transform = stack.pop() ?? transform
    },
  }
  return new Proxy(own, {
    get(target, key: string) {
      if (key in target) return target[key]
      return (..._args: unknown[]) => {
        calls.set(key, (calls.get(key) ?? 0) + 1)
      }
    },
    set(target, key: string, value) {
      target[key] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

describe("a long dashed PathView off screen", () => {
  it.each([false, true])("is not stroked while off screen (skipOffscreenLayout %s), and is once it comes in", skipOffscreenLayout => {
    const calls = new Map<string, number>()
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return countingContext(this, calls)
    } as never)
    const element = document.createElement("canvas")
    Object.defineProperty(element, "offsetWidth", { value: 400 })
    Object.defineProperty(element, "offsetHeight", { value: 300 })
    document.body.appendChild(element)
    const frames: (() => void)[] = []
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const scene = new Scene(element.getContext("2d")!, { scheduler })
    const surface = scene.createSurface()
    const layer = surface.createLayer(0, { skipOffscreenLayout })
    // A curve some 20,000 units long, dashed, far to the right of the screen.
    const curve = new PathView({
      path: cubicPath(new Point(5000, 0), new Point(10000, 8000), new Point(15000, -8000), new Point(20000, 0)),
      lineDash: [4, 4],
      strokeColor: "#888",
    })
    layer.add(curve)
    const flush = () => {
      while (frames.length > 0) frames.shift()!()
    }
    flush()
    for (let i = 0; i < 20; i++) {
      surface.camera.pan(new Point(-5, 0))
      flush()
    }
    expect(calls.get("stroke") ?? 0).toBe(0)
    expect(calls.get("setLineDash") ?? 0).toBe(0)
    surface.camera.pan(new Point(-4800, 0))
    flush()
    expect(calls.get("stroke")).toBeGreaterThan(0)
    scene.dispose()
  })
})
