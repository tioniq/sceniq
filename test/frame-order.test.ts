// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { type DrawState, View } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const own: Record<string, unknown> = {
    canvas,
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
  }
  return new Proxy(own, {
    get: (target, key: string) => (key in target ? target[key] : () => {}),
    set: (target, key: string, value) => {
      target[key] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

/** Records the value of `source` each time it is painted. */
class Probe extends View {
  painted: number[] = []
  constructor(private readonly source: ReturnType<typeof createVar<number>>) {
    super({ size: new Size(10, 10), location: new Point(0, 0) })
    this.registerVar(source)
  }
  protected override doDraw(_context: CanvasRenderingContext2D, _state: DrawState): void {
    this.painted.push(this.source.value)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

describe("frame order", () => {
  it("paints what an animation step set in the same frame", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return fakeContext(this)
    } as never)
    const element = document.createElement("canvas")
    Object.defineProperty(element, "offsetWidth", { value: 100 })
    Object.defineProperty(element, "offsetHeight", { value: 100 })
    document.body.appendChild(element)
    let time = 0
    const frames: (() => void)[] = []
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    // The scene exists, and subscribes, before the animation does.
    const scene = new Scene(element.getContext("2d")!, { scheduler })
    const value = createVar(0)
    const probe = new Probe(value)
    scene.createSurface().createLayer().add(probe)
    while (frames.length > 0) frames.shift()!()
    scheduler.animate(progress => (value.value = Math.round(progress * 100)), { duration: 100, now: () => time })
    const set: number[] = []
    for (let i = 0; i < 3; i++) {
      time += 25
      frames.shift()!()
      set.push(value.value)
    }
    // Each frame's paint shows the value its step set, not the previous frame's.
    expect(probe.painted.slice(-3)).toEqual(set)
    expect(set).toEqual([25, 50, 75])
    scene.dispose()
  })
})
