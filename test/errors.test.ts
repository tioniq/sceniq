// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Size } from "../src/geo/size"
import { Point } from "../src/geo/point"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const noop = () => {}
  return {
    canvas,
    globalAlpha: 1,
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
  throwing = false
  protected override doDraw(): void {
    this.draws++
    if (this.throwing) throw new Error("draw failed")
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

function manualScheduler(onError?: (error: unknown) => void) {
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback), onError })
  const flush = (max = 10) => {
    for (let i = 0; i < max && frames.length > 0; i++) frames.shift()!()
  }
  return { scheduler, frames, flush }
}

function scene(scheduler: FrameScheduler) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 200 })
  Object.defineProperty(element, "offsetHeight", { value: 100 })
  const result = new Scene(element.getContext("2d")!, { scheduler })
  const layer = result.createSurface().createLayer()
  return { scene: result, layer }
}

describe("error isolation", () => {
  it("a view that throws does not stop the views after it, nor another scene, and is reported", () => {
    const errors: unknown[] = []
    const { scheduler, flush } = manualScheduler(error => errors.push(error))
    const a = scene(scheduler)
    const b = scene(scheduler)
    const before = new Counting({ size: new Size(10, 10), location: new Point(5, 5) })
    const broken = new Counting({ size: new Size(10, 10), location: new Point(20, 20) })
    broken.throwing = true
    const after = new Counting({ size: new Size(10, 10), location: new Point(40, 40) })
    a.layer.add(before)
    a.layer.add(broken)
    a.layer.add(after)
    const other = new Counting({ size: new Size(10, 10) })
    b.layer.add(other)
    const context = (a.layer as unknown as { context: CanvasRenderingContext2D }).context
    const transformBefore = context.getTransform().toString()
    flush()
    expect(broken.draws).toBe(1)
    expect(after.draws).toBe(1)
    expect(other.draws).toBe(1)
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe("draw failed")
    // The thrown view skipped putting the transform back; the layer did it.
    expect(context.getTransform().toString()).toBe(transformBefore)
    a.scene.dispose()
    b.scene.dispose()
  })

  it("an animation that throws is stopped and releases the frame loop", () => {
    const errors: unknown[] = []
    const { scheduler, frames, flush } = manualScheduler(error => errors.push(error))
    let steps = 0
    const finished = vi.fn()
    scheduler.animate(
      () => {
        steps++
        if (steps === 2) throw new Error("step failed")
      },
      { duration: 1000, onFinished: finished },
    )
    const other = vi.fn()
    scheduler.onUpdate.subscribe(other)
    flush()
    expect(errors).toHaveLength(1)
    expect(scheduler.holders).toBe(0)
    expect(frames).toHaveLength(0)
    expect(other).toHaveBeenCalled()
    expect(finished).not.toHaveBeenCalled()
  })

  it("reports through console.error by default", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const { scheduler, flush } = manualScheduler()
    scheduler.scheduleUpdate(() => {
      throw new Error("action failed")
    })
    flush()
    expect(log).toHaveBeenCalled()
  })
})
