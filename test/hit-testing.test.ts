import { describe, expect, it } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { createPointerActionEvent, type PointerActionEventType } from "../src/input/pointer-action-event"
import { Layout } from "../src/layouts/layout"
import { ViewBox } from "../src/layouts/view-box"
import { type DrawState, DrawStateImpl, inverseRotateScale, View, type ViewOptions } from "../src/view"

const context = {} as CanvasRenderingContext2D

function action(type: PointerActionEventType, x: number, y: number) {
  return createPointerActionEvent({
    context,
    type,
    observeEvent: {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      button: 0,
      viewportPosition: new Point(x, y),
      movement: Point.zero,
    },
    viewportPosition: new Point(x, y),
    position: new Point(x, y),
  })
}

/** A 100 x 20 view at (100, 100): its centre is (150, 110). */
function box(options?: ViewOptions): { view: View; state: DrawState } {
  const view = new View({ viewBox: ViewBox.strictSize(new Size(100, 20)), location: new Point(100, 100), ...options })
  view.onChanged.subscribe(() => {})
  const bounds = new RectBounds(100, 100, 100, 20)
  const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
  const state = new DrawStateImpl(view, Point.zero, bounds, ViewBox.strictSize(new Size(100, 20)), true, screen)
  return { view, state }
}

describe("inverseRotateScale", () => {
  it("undoes a scale and a rotation about the pivot", () => {
    const p = inverseRotateScale(new Point(10, 0), 0, 0, Math.PI / 2, 2)
    expect(p.x).toBeCloseTo(0)
    expect(p.y).toBeCloseTo(-5)
  })
})

describe("hit testing", () => {
  it("hits inside the bounds of an untransformed view and misses outside", () => {
    const { view, state } = box()
    expect(view.handleMouseAction(action("move", 150, 110), state)).toBe(true)
    expect(view.handleMouseAction(action("move", 150, 125), state)).toBe(false)
  })

  it("hits where a scaled view is drawn, beyond its unscaled bounds", () => {
    const { view, state } = box({ scale: 2 })
    // Scaled 2x about (150, 110), the view spans 50..250 by 90..130.
    expect(view.handleMouseAction(action("move", 240, 125), state)).toBe(true)
    expect(view.handleMouseAction(action("move", 260, 110), state)).toBe(false)
  })

  it("grows the hit area with the hover scale while hovered", () => {
    const { view, state } = box({ hoverScale: 1.5 })
    expect(view.handleMouseAction(action("move", 150, 110), state)).toBe(true)
    expect(view.hovered.value).toBe(true)
    // Hovered at 1.5x the view spans 75..225; (215, 110) is outside the unscaled box.
    expect(view.handleMouseAction(action("move", 215, 110), state)).toBe(true)
  })

  it("hits where a rotated view is drawn", () => {
    const { view, state } = box({ rotation: Math.PI / 2 })
    // A quarter turn about (150, 110) stands the 100 x 20 box up: 140..160 by 60..160.
    expect(view.handleMouseAction(action("move", 150, 65), state)).toBe(true)
    expect(view.handleMouseAction(action("move", 190, 110), state)).toBe(false)
  })

  it("clicks only when down and up land on the view", () => {
    let clicks = 0
    const { view, state } = box({ scale: 2, onClick: () => clicks++ })
    view.handleMouseAction(action("down", 240, 125), state)
    view.handleMouseAction(action("up", 240, 125), state)
    expect(clicks).toBe(1)
  })

  it("hit-tests the children of a scaled layout in its frame", () => {
    let clicked = false
    const child = new View({ viewBox: ViewBox.strictSize(new Size(50, 50)), onClick: () => (clicked = true) })
    const layout = new Layout({ children: [child], scale: 2 })
    layout.onChanged.subscribe(() => {})
    const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
    const childState = new DrawStateImpl(child, Point.zero, new RectBounds(0, 0, 50, 50), ViewBox.min, true, screen)
    const state = new DrawStateImpl(layout, Point.zero, new RectBounds(0, 0, 50, 50), ViewBox.min, true, screen, [
      childState,
    ])
    // Scaled 2x about (25, 25), the child covers -25..75.
    layout.handleMouseAction(action("down", 70, 70), state)
    layout.handleMouseAction(action("up", 70, 70), state)
    expect(clicked).toBe(true)
  })
})
