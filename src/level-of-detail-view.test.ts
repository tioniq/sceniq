import { describe, expect, it } from "vitest"
import { LevelOfDetailView } from "./level-of-detail-view"
import { type DrawState, View } from "./view"
import { LayoutContext } from "./layouts/layout-context"
import { ViewBox } from "./layouts/view-box"
import { Size } from "./geo/size"
import { Point } from "./geo/point"
import { RectBounds } from "./graphics/rect-bounds"

class RecordingView extends View {
  draws = 0

  constructor() {
    super({ viewBox: ViewBox.strictSize(new Size(100, 200)) })
  }

  override draw(): void {
    this.draws++
  }
}

function fakeContext(scale: number): CanvasRenderingContext2D {
  return { getTransform: () => ({ a: scale, b: 0 }) } as unknown as CanvasRenderingContext2D
}

function setup(highReady: boolean) {
  const low = new RecordingView()
  const high = new RecordingView()
  let created = 0
  const lod = new LevelOfDetailView({
    low,
    createHigh: () => {
      created++
      return { view: high, isReady: () => highReady }
    },
    lowResolutionWidth: 200,
  })
  lod.onChanged.subscribe(() => {})
  // Draws the way a parent layout does: through the view its draw state names.
  const drawAt = (scale: number) => {
    const context = fakeContext(scale)
    const state = lod.getDrawState(
      new LayoutContext(context, ViewBox.max, Point.zero, new RectBounds(0, 0, 10_000, 10_000)),
    ) as DrawState
    state.view.draw(context, state)
  }
  return { low, high, drawAt, created: () => created }
}

describe("LevelOfDetailView", () => {
  it("is the view its draw state names, so parents reach its draw", () => {
    const { drawAt, low, high } = setup(true)
    drawAt(4)
    expect(high.draws).toBe(1)
    expect(low.draws).toBe(0)
  })

  it("draws low while low has enough pixels, and does not build high far from that", () => {
    const { drawAt, low, high, created } = setup(true)
    drawAt(1)
    expect(low.draws).toBe(1)
    expect(high.draws).toBe(0)
    expect(created()).toBe(0)
  })

  it("builds high ahead of time just below the switch, but still draws low there", () => {
    const { drawAt, low, high, created } = setup(true)
    drawAt(1.8)
    expect(created()).toBe(1)
    expect(low.draws).toBe(1)
    expect(high.draws).toBe(0)
  })

  it("draws low until high is ready", () => {
    const { drawAt, low, high } = setup(false)
    drawAt(4)
    expect(low.draws).toBe(1)
    expect(high.draws).toBe(0)
  })
})
