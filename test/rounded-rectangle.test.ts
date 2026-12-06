import { describe, expect, it } from "vitest"
import { insideRoundedRect, RoundedRectangleView } from "../src/drawables/rect/rounded-rectangle"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { LayoutContext } from "../src/layouts/layout-context"
import { ViewBox } from "../src/layouts/view-box"

const corners = (r: number) => ({ topLeft: r, topRight: r, bottomLeft: r, bottomRight: r })

describe("insideRoundedRect", () => {
  it("excludes the rounded-off corners", () => {
    expect(insideRoundedRect(10, 10, 20, 20, corners(10))).toBe(true)
    expect(insideRoundedRect(1, 1, 20, 20, corners(10))).toBe(false)
    expect(insideRoundedRect(19, 19, 20, 20, corners(10))).toBe(false)
    expect(insideRoundedRect(1, 1, 20, 20, corners(0))).toBe(true)
    expect(insideRoundedRect(21, 5, 20, 20, corners(0))).toBe(false)
  })

  it("shrinks radii that do not fit, as roundRect does", () => {
    // Radius 50 on a 20×20 square draws a circle of radius 10.
    expect(insideRoundedRect(3, 3, 20, 20, corners(50))).toBe(true)
    expect(insideRoundedRect(2, 2, 20, 20, corners(50))).toBe(false)
  })
})

describe("RoundedRectangleView hit testing", () => {
  /** Lays the view out in `box` and hit-tests it at (x, y). */
  const hit = (view: RoundedRectangleView, x: number, y: number, box: ViewBox = ViewBox.max) => {
    const context = { canvas: { width: 1000, height: 1000 } } as unknown as CanvasRenderingContext2D
    const state = view.getDrawState(new LayoutContext(context, box, Point.zero, new RectBounds(0, 0, 1000, 1000)))!
    return (view as unknown as { hitTest(c: unknown): boolean }).hitTest({
      position: new Point(x, y),
      localBounds: state.localBounds,
    })
  }

  it("is a background by default and interactive with a click handler or cursor", () => {
    const options = { size: new Size(20, 20), radius: 10, location: new Point(100, 100) }
    expect(hit(new RoundedRectangleView(options), 110, 110)).toBe(false)
    expect(hit(new RoundedRectangleView({ ...options, onClick: () => {} }), 110, 110)).toBe(true)
    expect(hit(new RoundedRectangleView({ ...options, hoverCursor: "pointer" }), 101, 101)).toBe(false)
    expect(hit(new RoundedRectangleView({ ...options, interactive: true }), 105, 110)).toBe(true)
  })

  it("hits a stretched or wrapping rectangle by its laid-out size", () => {
    const box = ViewBox.max.with({ maxWidth: 300, maxHeight: 40 })
    const stretched = new RoundedRectangleView({ viewBox: ViewBox.stretch(), radius: 10, interactive: true })
    expect(hit(stretched, 150, 20, box)).toBe(true)
    expect(hit(stretched, 299, 39, box)).toBe(false)
    expect(hit(stretched, 310, 20, box)).toBe(false)
    const wrapping = new RoundedRectangleView({ viewBox: ViewBox.wrap(50, 30), radius: 4, interactive: true })
    expect(hit(wrapping, 25, 15)).toBe(true)
  })
})
