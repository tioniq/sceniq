import { describe, expect, it } from "vitest"
import { shareZoomLevels, ZoomLevelView } from "./zoom-level-view"
import { type DrawState, View } from "./view"
import { Layout } from "./layouts/layout"
import { LayoutContext } from "./layouts/layout-context"
import { ViewBox } from "./layouts/view-box"
import { Size } from "./geo/size"
import { Point } from "./geo/point"
import { RectBounds } from "./graphics/rect-bounds"
import type { PointerActionEvent } from "./input/pointer-action-event"

class RecordingView extends View {
  measures = 0
  draws = 0
  hits = 0

  constructor() {
    super({ viewBox: ViewBox.strictSize(new Size(100, 200)) })
  }

  override getDrawState(context: LayoutContext): DrawState | null {
    this.measures++
    return super.getDrawState(context)
  }

  override draw(): void {
    this.draws++
  }

  override handleMouseAction(): boolean {
    this.hits++
    return true
  }
}

const CANVAS_WIDTH = 1000

/** One canvas a layer draws into. */
function fakeContext(): CanvasRenderingContext2D {
  return { canvas: { width: CANVAS_WIDTH }, translate: () => {} } as unknown as CanvasRenderingContext2D
}

/** A layer context at `scale` canvas pixels per unit, as `LayoutContext.create` derives it from the transform. */
function layoutContext(context: CanvasRenderingContext2D, scale: number): LayoutContext {
  const visible = new RectBounds(0, 0, CANVAS_WIDTH / scale, CANVAS_WIDTH / scale)
  return new LayoutContext(context, ViewBox.max, Point.zero, visible)
}

function setup(context = fakeContext()) {
  const detailedChild = new RecordingView()
  const detailed = new Layout({ children: [detailedChild] })
  const simplified = new RecordingView()
  const view = new ZoomLevelView({ detailed, simplified, referenceWidth: 100, simplifiedBelow: 24 })
  view.onChanged.subscribe(() => {})
  // Draws the way a Layer does: through the component it holds.
  const drawAt = (scale: number) => {
    const state = view.getDrawState(layoutContext(context, scale)) as DrawState
    view.draw(context, state)
    return state
  }
  return { view, detailedChild, simplified, drawAt }
}

describe("ZoomLevelView", () => {
  it("never measures the detailed subtree below the threshold", () => {
    const { detailedChild, simplified, drawAt } = setup()
    drawAt(0.2)
    drawAt(0.1)
    expect(detailedChild.measures).toBe(0)
    expect(simplified.draws).toBe(2)
  })

  it("never measures the simplified view above the threshold", () => {
    const { detailedChild, simplified, drawAt } = setup()
    drawAt(1)
    expect(simplified.measures).toBe(0)
    expect(detailedChild.measures).toBe(1)
  })

  it("switches back to detailed only past the hysteresis band", () => {
    const { view, drawAt } = setup()
    drawAt(0.2)
    expect(view.isSimplified).toBe(true)
    drawAt(0.28)
    expect(view.isSimplified).toBe(true)
    drawAt(0.31)
    expect(view.isSimplified).toBe(false)
    drawAt(0.235)
    expect(view.isSimplified).toBe(true)
  })

  it("gives a view laid out again after a while the level its neighbours went through", () => {
    const context = fakeContext()
    const onScreen = setup(context)
    const away = setup(context)
    onScreen.drawAt(0.28)
    away.drawAt(0.28)
    expect(away.view.isSimplified).toBe(false)
    // Zoomed out past the threshold and back into the band while `away` was not laid out.
    onScreen.drawAt(0.2)
    onScreen.drawAt(0.28)
    expect(onScreen.view.isSimplified).toBe(true)
    away.drawAt(0.28)
    expect(away.view.isSimplified).toBe(true)
  })

  it("keeps the levels of separate canvases apart", () => {
    const a = setup(fakeContext())
    const b = setup(fakeContext())
    a.drawAt(0.2)
    b.drawAt(0.28)
    expect(a.view.isSimplified).toBe(true)
    expect(b.view.isSimplified).toBe(false)
  })

  it("shares levels between canvases joined with shareZoomLevels", () => {
    const levels = new Map<string, boolean>()
    const first = fakeContext()
    const second = fakeContext()
    shareZoomLevels(first.canvas, levels)
    shareZoomLevels(second.canvas, levels)
    const screens = setup(first)
    const routes = setup(second)
    screens.drawAt(0.2)
    routes.drawAt(0.28)
    expect(routes.view.isSimplified).toBe(true)
  })

  it("hit-tests the view it drew", () => {
    const { view, simplified, drawAt } = setup()
    const state = drawAt(0.1)
    expect(view.handleMouseAction({} as PointerActionEvent, state)).toBe(true)
    expect(simplified.hits).toBe(1)
  })
})
