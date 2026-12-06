import { afterEach, describe, expect, it, vi } from "vitest"
import { PathView } from "../src/drawables/shape/path"
import {
  cubicPath,
  cubicPoint,
  distanceToPolylines,
  distanceToSegment,
  flattenPath,
  pathEnd,
  pathStart,
  polylinePath,
  polylinesBounds,
  quadraticPath,
} from "../src/geo/path"
import { Point } from "../src/geo/point"
import { RectBounds } from "../src/graphics/rect-bounds"
import { createPointerActionEvent } from "../src/input/pointer-action-event"
import { LayoutContext } from "../src/layouts/layout-context"
import { ViewBox } from "../src/layouts/view-box"

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A context whose transform scales by `scale` (zoom times DPR). */
function contextAt(scale: number): CanvasRenderingContext2D {
  return { getTransform: () => ({ a: scale, b: 0, c: 0, d: scale, e: 0, f: 0 }) } as unknown as CanvasRenderingContext2D
}

describe("path geometry", () => {
  it("measures the distance to a segment, clamped to its ends", () => {
    expect(distanceToSegment(new Point(5, 3), new Point(0, 0), new Point(10, 0))).toBeCloseTo(3)
    expect(distanceToSegment(new Point(-4, 3), new Point(0, 0), new Point(10, 0))).toBeCloseTo(5)
  })

  it("flattens curves onto points that lie on them", () => {
    const p0 = new Point(0, 0)
    const c1 = new Point(0, 100)
    const c2 = new Point(100, 100)
    const p3 = new Point(100, 0)
    const [line] = flattenPath(cubicPath(p0, c1, c2, p3), 8)
    expect(line).toHaveLength(9)
    expect(line[4].x).toBeCloseTo(cubicPoint(p0, c1, c2, p3, 0.5).x)
    expect(line[4].y).toBeCloseTo(75)
    expect(line[8].equals(p3)).toBe(true)
  })

  it("finds the distance to a curve, not to its control polygon", () => {
    const polylines = flattenPath(cubicPath(new Point(0, 0), new Point(0, 100), new Point(100, 100), new Point(100, 0)))
    // The curve's top is at y = 75; the control points at y = 100 are 25 away from it.
    expect(distanceToPolylines(new Point(50, 75), polylines)).toBeLessThan(0.1)
    expect(distanceToPolylines(new Point(50, 100), polylines)).toBeCloseTo(25, 1)
  })

  it("bounds the curve itself", () => {
    const bounds = polylinesBounds(flattenPath(quadraticPath(new Point(0, 0), new Point(50, 100), new Point(100, 0))))
    expect(bounds.x).toBeCloseTo(0)
    expect(bounds.width).toBeCloseTo(100)
    expect(bounds.height).toBeCloseTo(50, 1)
  })

  it("knows the direction a path arrives in and leaves from", () => {
    const end = pathEnd(cubicPath(new Point(0, 0), new Point(0, 50), new Point(100, 50), new Point(100, 100)))
    expect(end?.direction.x).toBeCloseTo(0)
    expect(end?.direction.y).toBeCloseTo(1)
    const start = pathStart(polylinePath([new Point(10, 0), new Point(0, 0)]))
    expect(start?.point.equals(new Point(10, 0))).toBe(true)
    expect(start?.direction.x).toBeCloseTo(1)
  })

  it("closes a polyline back to its start", () => {
    const [line] = flattenPath(polylinePath([new Point(0, 0), new Point(10, 0), new Point(10, 10)], true))
    expect(line[line.length - 1].equals(new Point(0, 0))).toBe(true)
  })
})

describe("PathView", () => {
  const curve = () =>
    new PathView({
      path: cubicPath(new Point(0, 0), new Point(0, 100), new Point(100, 100), new Point(100, 0)),
      lineWidth: 2,
      location: new Point(1000, 0),
    })

  it("hits the stroke within the tolerance and misses the empty middle of its bounds", () => {
    vi.stubGlobal("devicePixelRatio", 1)
    const view = curve()
    view.onChanged.subscribe(() => {})
    const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
    const state = view.getDrawState(new LayoutContext(contextAt(1), ViewBox.max, Point.zero, screen))!
    const at = (x: number, y: number) =>
      createPointerActionEvent({
        context: contextAt(1),
        type: "move",
        observeEvent: { altKey: false, ctrlKey: false, shiftKey: false, metaKey: false, button: -1, viewportPosition: new Point(x, y), movement: Point.zero },
        viewportPosition: new Point(x, y),
        position: new Point(x, y),
      })
    expect(view.handleMouseAction(at(1050, 75 + 4), state)).toBe(true)
    expect(view.handleMouseAction(at(1050, 30), state)).toBe(false)
    expect(view.handleMouseAction(at(1050, 75 + 8), state)).toBe(false)
  })

  it("measures the tolerance in screen pixels, so it shrinks in world units when zoomed in", () => {
    vi.stubGlobal("devicePixelRatio", 1)
    const view = curve()
    // 4 CSS px of tolerance plus a 1-unit half width: at zoom 4 that is 1 + 1 world units.
    expect(view.isPointOnStroke(new Point(50, 76.5), 1)).toBe(true)
    expect(view.isPointOnStroke(new Point(50, 78), 1)).toBe(false)
  })

  it("keeps its line width constant on screen when asked", () => {
    vi.stubGlobal("devicePixelRatio", 2)
    const view = new PathView({ path: polylinePath([new Point(0, 0), new Point(100, 0)]), lineWidth: 2, constantScreenWidth: true })
    const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
    // Transform scale 8 = zoom 4 at DPR 2: 2 CSS px are 0.5 world units.
    const state = view.getDrawState(new LayoutContext(contextAt(8), ViewBox.max, Point.zero, screen))!
    expect(state.localBounds.height).toBeCloseTo(0.5)
    expect(view.isPointOnStroke(new Point(50, 0.2))).toBe(true)
    expect(view.isPointOnStroke(new Point(50, 0.4))).toBe(false)
  })

  it("makes room for arrowheads in its bounds", () => {
    const view = new PathView({ path: polylinePath([new Point(0, 0), new Point(100, 0)]), endArrow: { size: 12 } })
    const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
    const state = view.getDrawState(new LayoutContext(contextAt(1), ViewBox.max, Point.zero, screen))!
    expect(state.localBounds.height).toBeCloseTo(24)
  })
})
