// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest"
import { Drawable, DrawableContent } from "../src/drawable"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { ViewContainer } from "../src/layouts/view-container"
import { ViewBox } from "../src/layouts/view-box"

class Dot extends Drawable {
  seenContext: unknown = undefined
  draw(): void {}
  override getVisibleBounds(context: CanvasRenderingContext2D): RectBounds | null {
    this.seenContext = context
    return new RectBounds(0, 0, 4, 4)
  }
  change(): void {
    this.invalidate()
  }
}

class Content extends DrawableContent {
  get size(): Size | null {
    return new Size(3, 3)
  }
  draw(): void {}
  change(): void {
    this.invalidate()
  }
}

describe("ViewContainer", () => {
  it("follows its drawable's changes", () => {
    const dot = new Dot()
    const view = new ViewContainer({ content: dot })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    dot.change()
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it("follows its drawable content's changes", () => {
    const content = new Content()
    const view = new ViewContainer({ content })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    content.change()
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it("measures a drawable with a real context, not null", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ canvas: {} } as never)
    const dot = new Dot()
    const view = new ViewContainer({ content: dot })
    expect(view.getDrawBounds(ViewBox.max).size).toEqual(new Size(4, 4))
    expect(dot.seenContext).not.toBeNull()
  })
})
