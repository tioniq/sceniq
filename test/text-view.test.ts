import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { TextView } from "../src/drawables/text/text"
import { Point } from "../src/geo/point"
import { RectBounds } from "../src/graphics/rect-bounds"
import { LayoutContext } from "../src/layouts/layout-context"
import { ViewBox } from "../src/layouts/view-box"
import { Size } from "../src/geo/size"
import { DrawStateImpl } from "../src/view"

/** A 2D context that measures 10 per character and records what is drawn. */
function recordingContext() {
  const drawn: { text: string; x: number; y: number; direction: string; align: string }[] = []
  const context = {
    font: "",
    direction: "ltr",
    textAlign: "start",
    fillStyle: "",
    translate() {},
    measureText: (text: string) => ({
      width: Array.from(text).length * 10,
      fontBoundingBoxAscent: 8,
      fontBoundingBoxDescent: 2,
    }),
    fillText(text: string, x: number, y: number, maxWidth?: number) {
      if (maxWidth !== undefined) {
        throw new Error("text must not be squashed with maxWidth")
      }
      drawn.push({ text, x, y, direction: this.direction, align: this.textAlign })
    },
  }
  return { context, drawn }
}

const measuring = recordingContext()
let measureCalls = 0

beforeAll(() => {
  // getMeasureContext makes an OffscreenCanvas on first use.
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        const original = measuring.context.measureText
        return {
          ...measuring.context,
          measureText: (text: string) => {
            measureCalls++
            return original(text)
          },
        }
      }
    },
  )
})

afterAll(() => {
  vi.unstubAllGlobals()
})

function drawAt(view: TextView, width: number) {
  const { context, drawn } = recordingContext()
  const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
  const box = ViewBox.strictSize(new Size(width, 100))
  view.onChanged.subscribe(() => {})
  const state = new DrawStateImpl(view, Point.zero, new RectBounds(0, 0, width, 100), box, true, screen)
  view.draw(context as unknown as CanvasRenderingContext2D, state)
  return drawn
}

describe("TextView", () => {
  it("measures its wrapped size", () => {
    const view = new TextView({ text: "aaa bbb", viewBox: ViewBox.max })
    const context = new LayoutContext(
      {} as CanvasRenderingContext2D,
      ViewBox.strictSize(new Size(50, 100)).constrainBy(ViewBox.max),
      Point.zero,
      new RectBounds(0, 0, 1000, 1000),
    )
    const state = view.getDrawState(context)!
    expect(state.localBounds.width).toBe(30)
    expect(state.localBounds.height).toBe(20)
  })

  it("aligns lines from cached widths, without measuring per frame", () => {
    const view = new TextView({ text: "ab\nabcd", align: "right" })
    drawAt(view, 100)
    const before = measureCalls
    const drawn = drawAt(view, 100)
    expect(measureCalls).toBe(before)
    expect(drawn.map(d => d.x)).toEqual([80, 60])
  })

  it("centres lines", () => {
    const drawn = drawAt(new TextView({ text: "ab", align: "center" }), 100)
    expect(drawn[0].x).toBe(40)
  })

  it("sets the direction and resolves start and end alignment by it", () => {
    const view = new TextView({ text: "שלום", direction: "rtl", align: "start" })
    const drawn = drawAt(view, 100)
    expect(drawn[0].direction).toBe("rtl")
    expect(drawn[0].align).toBe("left")
    expect(drawn[0].x).toBe(60)
  })

  it("ellipsizes instead of squashing a line that does not fit", () => {
    const view = new TextView({ text: "abcdefghij", breakLongWords: false })
    const drawn = drawAt(view, 50)
    expect(drawn[0].text).toBe("abcd…")
  })

  it("stops at maxLines", () => {
    const view = new TextView({ text: "aa bb cc dd", maxLines: 2 })
    const drawn = drawAt(view, 25)
    expect(drawn.map(d => d.text)).toEqual(["aa", "b…"])
  })
})

describe("TextView width", () => {
  const measure = (viewBox: ViewBox, container: ViewBox) =>
    new TextView({ text: "aaa bbb", viewBox })
      .getDrawState(new LayoutContext({} as CanvasRenderingContext2D, container, Point.zero, new RectBounds(0, 0, 1000, 1000)))!
      .localBounds.size

  it("takes a fixed width whole, so alignment has room", () => {
    expect(measure(ViewBox.fromOptional(120, "min"), ViewBox.max)).toEqual(new Size(120, 10))
  })

  it("shrinks to its widest line otherwise", () => {
    expect(measure(ViewBox.wrap(), ViewBox.max.with({ maxWidth: 200 }))).toEqual(new Size(70, 10))
  })
})

describe("TextView canvas state", () => {
  it("sets every font property and a default colour, so one view's style does not leak into the next", () => {
    const { context } = recordingContext()
    const state = context as unknown as CanvasRenderingContext2D & Record<string, unknown>
    const screen = new RectBounds(-1e6, -1e6, 2e6, 2e6)
    const draw = (view: TextView) => {
      view.onChanged.subscribe(() => {})
      const box = ViewBox.strictSize(new Size(100, 100))
      view.draw(state, new DrawStateImpl(view, Point.zero, new RectBounds(0, 0, 100, 100), box, true, screen))
    }
    draw(new TextView({ text: "a", color: "red", font: { stretch: "condensed", variantCaps: "small-caps", kerning: "none" } }))
    expect(state.fontStretch).toBe("condensed")
    draw(new TextView({ text: "b" }))
    expect(state.fontStretch).toBe("normal")
    expect(state.fontVariantCaps).toBe("normal")
    expect(state.fontKerning).toBe("auto")
    expect(state.fillStyle).toBe("#000000")
  })

  it("measures again when anything of its layout changes, and only then", () => {
    const view = new TextView({ text: "abc def" })
    drawAt(view, 100)
    const before = measureCalls
    drawAt(view, 100)
    expect(measureCalls).toBe(before)
    view.maxLines = 1
    drawAt(view, 30)
    expect(measureCalls).toBeGreaterThan(before)
    const after = measureCalls
    view.font = { ...view.font, kerning: "none" }
    drawAt(view, 30)
    expect(measureCalls).toBeGreaterThan(after)
  })
})
