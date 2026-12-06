// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { CachedView, cacheScaleFor } from "../src/cached-view"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { LayoutContext } from "../src/layouts/layout-context"
import { ViewBox } from "../src/layouts/view-box"
import { type DrawState, View } from "../src/view"

interface FakeContext {
  canvas: HTMLCanvasElement
  transform: DOMMatrix
  images: { image: unknown; x: number; y: number; width: number; height: number }[]
}

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D & FakeContext {
  const context = {
    canvas,
    transform: new DOMMatrix(),
    images: [] as FakeContext["images"],
    globalAlpha: 1,
    getTransform() {
      return DOMMatrix.fromMatrix(context.transform)
    },
    setTransform(a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) {
      context.transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate(x: number, y: number) {
      context.transform = context.transform.translate(x, y)
    },
    scale(x: number, y: number) {
      context.transform = context.transform.scale(x, y)
    },
    rotate() {},
    drawImage(image: unknown, x: number, y: number, width: number, height: number) {
      context.images.push({ image, x, y, width, height })
    },
  }
  return context as unknown as CanvasRenderingContext2D & FakeContext
}

/** A 40×20 view that records the scale it was drawn at. */
class Probe extends View {
  readonly scales: number[] = []
  constructor(readonly color = createVar("red")) {
    super({ viewBox: ViewBox.strictSize(new Size(40, 20)), location: new Point(5, 5) })
    this.registerVar(color)
  }
  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    const t = context.getTransform()
    this.scales.push(Math.hypot(t.a, t.b))
  }
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const self = this as HTMLCanvasElement & { __context?: CanvasRenderingContext2D }
    self.__context ??= fakeContext(this)
    return self.__context
  } as never)
})

afterEach(() => {
  vi.restoreAllMocks()
})

function drawAt(view: View, scale: number): FakeContext {
  const target = fakeContext(document.createElement("canvas"))
  target.setTransform(scale, 0, 0, scale, 0, 0)
  const state = view.getDrawState(
    new LayoutContext(target, ViewBox.max, Point.zero, new RectBounds(-1000, -1000, 4000, 4000)),
  )!
  view.draw(target, state)
  return target
}

describe("CachedView", () => {
  it("takes its child's bounds", () => {
    const view = new CachedView({ child: new Probe() })
    const state = view.getDrawState(LayoutContext.create(fakeContext(document.createElement("canvas"))))!
    expect(state.localBounds).toEqual(new RectBounds(5, 5, 40, 20))
  })

  it("draws the child once at the screen's resolution and then reuses the bitmap", () => {
    const child = new Probe()
    const view = new CachedView({ child })
    const subscription = view.onChanged.subscribe(() => {})
    const first = drawAt(view, 2)
    drawAt(view, 2)
    expect(child.scales).toEqual([2])
    const cache = view.cacheCanvas!
    expect([cache.width, cache.height]).toEqual([80, 40])
    expect(first.images[0]).toMatchObject({ x: 5, y: 5, width: 40, height: 20 })
    subscription.dispose()
  })

  it("draws again, sharper, when zoomed in past the next step", () => {
    const child = new Probe()
    const view = new CachedView({ child })
    const subscription = view.onChanged.subscribe(() => {})
    drawAt(view, 1)
    drawAt(view, 1.2)
    drawAt(view, 3)
    expect(child.scales.map(s => +s.toFixed(3))).toEqual([1, 1.425, 4])
    expect(view.cacheCanvas!.width).toBe(160)
    subscription.dispose()
  })

  it("draws again when the child changes", () => {
    const child = new Probe()
    const view = new CachedView({ child })
    let changes = 0
    const subscription = view.onChanged.subscribe(() => changes++)
    drawAt(view, 1)
    child.color.value = "blue"
    expect(changes).toBe(1)
    drawAt(view, 1)
    expect(child.scales).toHaveLength(2)
    subscription.dispose()
  })

  it("caps the bitmap size", () => {
    const view = new CachedView({ child: new Probe(), maxCacheSide: 100 })
    drawAt(view, 16)
    expect(view.cacheCanvas!.width).toBe(100)
    expect(view.cacheCanvas!.height).toBe(50)
  })

  it("keeps a fixed cache size when given one", () => {
    const child = new Probe()
    const view = new CachedView({ child, cacheSize: new Size(20, 10) })
    drawAt(view, 1)
    drawAt(view, 8)
    expect(child.scales).toEqual([0.5])
    expect(view.cacheCanvas!.width).toBe(20)
  })
})

describe("cacheScaleFor", () => {
  it("rounds up to a power of √2", () => {
    expect(cacheScaleFor(1)).toBeCloseTo(1)
    expect(cacheScaleFor(1.3)).toBeCloseTo(Math.SQRT2)
    expect(cacheScaleFor(2)).toBeCloseTo(2)
    expect(cacheScaleFor(0.3)).toBeCloseTo(0.5 / Math.SQRT2)
    expect(cacheScaleFor(0)).toBe(1)
  })
})

describe("CachedView input", () => {
  it("forwards pointer input to its child, placed where the cache is drawn", async () => {
    const { createPointerActionEvent } = await import("../src/input/pointer-action-event")
    let clicks = 0
    const button = new View({ size: new Size(20, 20), location: new Point(10, 10), onClick: () => clicks++ })
    const cached = new CachedView({ child: button, location: new Point(100, 0) })
    cached.onChanged.subscribe(() => {})
    const target = fakeContext(document.createElement("canvas"))
    const state = cached.getDrawState(new LayoutContext(target, ViewBox.max, Point.zero, new RectBounds(-1000, -1000, 4000, 4000)))!
    cached.draw(target, state)
    const press = (type: "down" | "up", x: number, y: number) =>
      createPointerActionEvent({
        context: target,
        type,
        observeEvent: { button: 0, movement: Point.zero, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false } as never,
        viewportPosition: new Point(x, y),
      })
    expect(cached.handleMouseAction(press("down", 115, 15), state)).toBe(true)
    cached.handleMouseAction(press("up", 115, 15), state)
    expect(clicks).toBe(1)
    // Outside the button (where it would be without the cache's location): no click.
    cached.handleMouseAction(press("down", 15, 15), state)
    cached.handleMouseAction(press("up", 15, 15), state)
    expect(clicks).toBe(1)
  })
})
