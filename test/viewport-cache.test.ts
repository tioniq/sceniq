// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { RectBounds } from "../src/graphics/rect-bounds"
import { ViewportCache } from "../src/viewport-cache"

interface Image {
  x: number
  y: number
  width: number
  height: number
}

/** A context that records transforms and drawn images; `canvas` is a stand-in of the given size. */
function fakeContext(width: number, height: number) {
  const context = {
    canvas: { width, height },
    transform: new DOMMatrix(),
    images: [] as Image[],
    stack: [] as DOMMatrix[],
    getTransform() {
      return DOMMatrix.fromMatrix(context.transform)
    },
    setTransform(a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) {
      context.transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    save() {
      context.stack.push(context.transform)
    },
    restore() {
      context.transform = context.stack.pop() ?? context.transform
    },
    clearRect() {},
    drawImage(_image: unknown, x: number, y: number, w: number, h: number) {
      context.images.push({ x, y, width: w, height: h })
    },
  }
  return context
}

/** Every `<canvas>` the cache makes gets a recording context too. */
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this.width, this.height) as never
  } as never)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function camera(context: ReturnType<typeof fakeContext>, scale: number, x: number, y: number) {
  context.setTransform(scale, 0, 0, scale, -x * scale, -y * scale)
}

function setup(options: { moving?: ReturnType<typeof createVar<boolean>>; settleDelay?: number } = {}) {
  const paints: { area: RectBounds; scale: number }[] = []
  const cache = new ViewportCache({
    paint: (_context, area, scale) => paints.push({ area, scale }),
    ...options,
  })
  let changes = 0
  cache.onChanged.subscribe(() => changes++)
  const screen = fakeContext(400, 200)
  return { cache, paints, screen, changes: () => changes }
}

describe("ViewportCache", () => {
  it("paints the screen and a whole-pixel margin once, and draws it pixel for pixel at rest", () => {
    const { cache, paints, screen } = setup()
    camera(screen, 2, 10, 20)
    cache.draw(screen as never)
    expect(paints).toHaveLength(1)
    expect(paints[0].scale).toBe(2)
    // 400×200 screen pixels at 2 per unit from (10, 20), plus 100 and 50 pixels of margin.
    expect(paints[0].area.x).toBe(10 - 50)
    expect(paints[0].area.y).toBe(20 - 25)
    expect(paints[0].area.width).toBe(300)
    expect(paints[0].area.height).toBe(150)
    expect(cache.cacheCanvas?.width).toBe(600)
    expect(cache.cacheCanvas?.height).toBe(300)
    expect(screen.images.at(-1)).toEqual({ x: -100, y: -50, width: 600, height: 300 })
    // Drawing put the caller's transform back.
    expect(screen.transform.a).toBe(2)
    cache.draw(screen as never)
    expect(paints).toHaveLength(1)
    cache.dispose()
  })

  it("slides and stretches while the camera moves inside the margin and the stretch, and paints afresh once it rests", () => {
    vi.useFakeTimers()
    const { cache, paints, screen, changes } = setup({ settleDelay: 100 })
    camera(screen, 2, 10, 20)
    cache.draw(screen as never)
    camera(screen, 2, 30, 20)
    cache.draw(screen as never)
    camera(screen, 2.5, 30, 25)
    cache.draw(screen as never)
    expect(paints).toHaveLength(1)
    const slid = screen.images.at(-1)!
    expect(slid.width).toBeCloseTo(300 * 2.5)
    expect(slid.x).toBeCloseTo((-40 - 30) * 2.5)
    const before = changes()
    vi.advanceTimersByTime(100)
    expect(changes()).toBe(before + 1)
    cache.draw(screen as never)
    expect(paints).toHaveLength(2)
    expect(paints[1].scale).toBe(2.5)
    cache.dispose()
  })

  it("paints afresh at once when the view leaves the margin or zooms past the stretch", () => {
    const { cache, paints, screen } = setup()
    camera(screen, 2, 10, 20)
    cache.draw(screen as never)
    camera(screen, 2, 70, 20)
    cache.draw(screen as never)
    expect(paints).toHaveLength(2)
    camera(screen, 3.3, 70, 20)
    cache.draw(screen as never)
    expect(paints).toHaveLength(3)
    cache.dispose()
  })

  it("goes by a moving variable instead of the timer: painted afresh when it turns false", () => {
    const moving = createVar(false)
    const { cache, paints, screen, changes } = setup({ moving })
    camera(screen, 2, 10, 20)
    cache.draw(screen as never)
    // A jump while nothing moves the camera is painted for at once.
    camera(screen, 2, 20, 20)
    cache.draw(screen as never)
    expect(paints).toHaveLength(2)
    moving.value = true
    camera(screen, 2, 30, 20)
    cache.draw(screen as never)
    expect(paints).toHaveLength(2)
    const before = changes()
    moving.value = false
    expect(changes()).toBe(before + 1)
    cache.draw(screen as never)
    expect(paints).toHaveLength(3)
    cache.dispose()
  })

  it("paints again after refresh and a resize, and frees its bitmap on dispose", () => {
    const { cache, paints, screen } = setup()
    camera(screen, 1, 0, 0)
    cache.draw(screen as never)
    cache.refresh()
    cache.draw(screen as never)
    expect(paints).toHaveLength(2)
    screen.canvas.width = 500
    cache.draw(screen as never)
    expect(paints).toHaveLength(3)
    const bitmap = cache.cacheCanvas!
    cache.dispose()
    expect(bitmap.width).toBe(0)
    expect(cache.cacheCanvas).toBeNull()
    cache.draw(screen as never)
    expect(paints).toHaveLength(3)
  })
})
