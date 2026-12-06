import { describe, expect, it } from "vitest"
import { BlurredView } from "./blurred-view"
import { type DrawState, View } from "./view"
import { LayoutContext } from "./layouts/layout-context"
import { ViewBox } from "./layouts/view-box"
import { Size } from "./geo/size"
import { Point } from "./geo/point"
import { RectBounds } from "./graphics/rect-bounds"

class FilterRecordingView extends View {
  readonly filters: string[] = []
  readonly states: DrawState[] = []

  constructor() {
    super({ viewBox: ViewBox.strictSize(new Size(100, 200)) })
  }

  override draw(context: CanvasRenderingContext2D, state: DrawState): void {
    this.filters.push(context.filter)
    this.states.push(state)
  }
}

// Draws the way a parent layout does: through the view its draw state names.
function drawThroughParent(view: View): CanvasRenderingContext2D {
  const context = { filter: "none" } as CanvasRenderingContext2D
  const state = view.getDrawState(
    new LayoutContext(context, ViewBox.max, Point.zero, new RectBounds(0, 0, 10_000, 10_000)),
  ) as DrawState
  state.view.draw(context, state)
  return context
}

describe("BlurredView", () => {
  it("blurs its child when drawn by a parent", () => {
    const child = new FilterRecordingView()
    const blurred = new BlurredView({ child, radius: 10 })

    const context = drawThroughParent(blurred)

    expect(child.filters).toEqual(["blur(10px)"])
    expect(child.states[0].view).toBe(child)
    expect(context.filter).toBe("none")
  })

  it("draws its child unfiltered at radius 0", () => {
    const child = new FilterRecordingView()
    drawThroughParent(new BlurredView({ child, radius: 0 }))

    expect(child.filters).toEqual(["none"])
  })
})
