import { describe, expect, it } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { Container } from "../src/layouts/container"
import { HorizontalLayout } from "../src/layouts/horizontal-layout"
import { Layout } from "../src/layouts/layout"
import { LayoutContext } from "../src/layouts/layout-context"
import { LinearLayout } from "../src/layouts/linear-layout"
import { VerticalLayout } from "../src/layouts/vertical-layout"
import { ViewBox } from "../src/layouts/view-box"
import { type DrawState, DrawStateImpl, View } from "../src/view"

const context = { canvas: { width: 1000, height: 1000 } } as unknown as CanvasRenderingContext2D

function layout(view: View, box: ViewBox = ViewBox.max, screen = new RectBounds(0, 0, 1000, 1000)): DrawState {
  const state = view.getDrawState(new LayoutContext(context, box, Point.zero, screen))
  if (!state) {
    throw new Error("no draw state")
  }
  return state
}

function box(width: number, height: number, options?: { location?: Point }): View {
  return new View({ viewBox: ViewBox.strictSize(new Size(width, height)), location: options?.location })
}

/** Each child's top-left in the layout's coordinates. */
function offsets(state: DrawState): [number, number][] {
  return (state.childrenOffsets ?? []).map(p => [p.x, p.y])
}

describe("ViewBox", () => {
  it("resolves fixed, wrapping and stretching sizes", () => {
    expect(ViewBox.strictSize(new Size(10, 20)).getRealSize()).toEqual(new Size(10, 20))
    expect(ViewBox.wrap(5, 5).getRealSize(new Size(2, 30))).toEqual(new Size(5, 30))
    const stretch = ViewBox.stretch().with({ maxWidth: 300, maxHeight: 200 })
    expect(stretch.getRealSize(new Size(1, 1))).toEqual(new Size(300, 200))
  })

  it("cuts padding from every bound without going below zero", () => {
    const cut = new ViewBox(100, "max", 40, 0, 200, 50).cut(30, 60)
    expect(cut).toEqual(new ViewBox(70, "max", 10, 0, 170, 0))
  })

  it("keeps a fixed size inside its container's limits", () => {
    const container = ViewBox.max.with({ maxWidth: 80, maxHeight: 500 })
    const constrained = ViewBox.strictSize(new Size(120, 40)).constrainBy(container)
    // A strict size is its own minimum, so it wins over a smaller container.
    expect(constrained.width).toBe(120)
    const flexible = new ViewBox(120, 40, 0, 0, Infinity, Infinity).constrainBy(container)
    expect(flexible.width).toBe(80)
    expect(flexible.height).toBe(40)
  })

  it("wraps when stretching inside a wrapping container", () => {
    const constrained = ViewBox.stretch().constrainBy(ViewBox.wrap().with({ maxWidth: 300 }))
    expect(constrained.width).toBe("min")
    expect(constrained.maxWidth).toBe(300)
  })

  it("stretches to a fixed container's size", () => {
    const constrained = ViewBox.stretch().constrainBy(ViewBox.strictSize(new Size(250, 120)))
    expect(constrained.width).toBe("max")
    expect(constrained.maxWidth).toBe(250)
    expect(constrained.getRealSize()).toEqual(new Size(250, 120))
  })

  it("fills in missing limits from the size", () => {
    expect(ViewBox.fromOptional(50, "min")).toEqual(new ViewBox(50, "min", 50, 0, 50, Infinity))
    expect(ViewBox.fromOptional(10, 10, 20, undefined, undefined, 5)).toEqual(new ViewBox(20, 5, 20, 10, 20, 5))
  })

  it("compares by value", () => {
    expect(ViewBox.wrap(1, 2).equals(ViewBox.wrap(1, 2))).toBe(true)
    expect(ViewBox.wrap(1, 2).equals(ViewBox.wrap(2, 1))).toBe(false)
  })
})

describe("Layout", () => {
  it("wraps its largest child plus padding", () => {
    const state = layout(new Layout({ children: [box(40, 10), box(20, 30)], padding: 5 }), ViewBox.wrap())
    expect(state.localBounds).toEqual(new RectBounds(0, 0, 50, 40))
    expect(offsets(state)).toEqual([
      [5, 5],
      [5, 5],
    ])
  })

  it("draws children in the order given", () => {
    const first = box(10, 10)
    const second = box(10, 10)
    const state = layout(new Layout({ children: [first, second] }), ViewBox.wrap())
    expect(state.children!.map(child => child.view)).toEqual([first, second])
  })

  it("aligns children in a fixed box", () => {
    const view = new Layout({
      children: [box(20, 10)],
      viewBox: ViewBox.strictSize(new Size(100, 50)),
      horizontalAlign: "center",
      verticalAlign: "end",
    })
    const state = layout(view)
    expect(state.localBounds.size).toEqual(new Size(100, 50))
    expect(offsets(state)).toEqual([[40, 40]])
  })

  it("follows a variable alignment", () => {
    const view = new Layout({
      children: [box(20, 10)],
      viewBox: ViewBox.strictSize(new Size(100, 50)),
      horizontalAlign: "start",
    })
    expect(offsets(layout(view))[0][0]).toBe(0)
    view.horizontalAlign = "end"
    expect(offsets(layout(view))[0][0]).toBe(80)
  })

  it("lays out a child added later and forgets a removed one", () => {
    const view = new Layout()
    let changes = 0
    const subscription = view.onChanged.subscribe(() => changes++)
    const child = box(30, 30)
    const added = view.addChild(child)
    expect(changes).toBe(1)
    expect(layout(view, ViewBox.wrap()).localBounds.size).toEqual(new Size(30, 30))
    added.dispose()
    expect(changes).toBe(2)
    expect(layout(view, ViewBox.wrap()).localBounds.size).toEqual(Size.zero)
    subscription.dispose()
  })

  it("is invalidated when a child changes, while it is visible", () => {
    const child = box(10, 10)
    const view = new Layout({ children: [child] })
    let changes = 0
    const subscription = view.onChanged.subscribe(() => changes++)
    child.location = new Point(5, 5)
    expect(changes).toBe(1)
    view.visible = false
    const afterHide = changes
    child.location = new Point(6, 6)
    expect(changes).toBe(afterHide)
    subscription.dispose()
  })

  it("marks children outside the screen as not visible", () => {
    const view = new Layout({ children: [box(10, 10, { location: new Point(2000, 0) }), box(10, 10)] })
    const state = layout(view, ViewBox.wrap())
    expect(state.children!.map(child => child.visibleInScreen)).toEqual([false, true])
    expect(state.visibleInScreen).toBe(true)
  })

  it("Container holds one child, with a background sized to its content", () => {
    const background = new View({ viewBox: ViewBox.stretch() })
    const view = new Container({ child: box(60, 20), padding: { horizontal: 10, vertical: 4 }, background })
    const state = layout(view, ViewBox.wrap())
    expect(state.localBounds.size).toEqual(new Size(80, 28))
    expect(state.children![0].view).toBe(background)
    expect(state.children![0].localBounds.size).toEqual(new Size(60, 20))
  })
})

describe("LinearLayout", () => {
  it("stacks children vertically with a gap", () => {
    const view = new LinearLayout({ children: [box(30, 10), box(50, 20), box(10, 5)], gap: 4 })
    const state = layout(view, ViewBox.wrap())
    expect(offsets(state)).toEqual([
      [0, 0],
      [0, 14],
      [0, 38],
    ])
    expect(state.localBounds.size).toEqual(new Size(50, 43))
  })

  it("stacks children horizontally with padding", () => {
    const view = new HorizontalLayout({ children: [box(30, 10), box(20, 20)], gap: 2, padding: 3 })
    const state = layout(view, ViewBox.wrap())
    expect(offsets(state)).toEqual([
      [3, 3],
      [35, 3],
    ])
    expect(state.localBounds.size).toEqual(new Size(58, 26))
  })

  it("VerticalLayout is a vertical LinearLayout", () => {
    expect(new VerticalLayout().orientation).toBe("vertical")
    expect(new HorizontalLayout().orientation).toBe("horizontal")
  })

  it("aligns children on the cross axis", () => {
    const view = new LinearLayout({
      children: [box(20, 10), box(60, 10)],
      horizontalAlign: "center",
      viewBox: ViewBox.strictSize(new Size(100, 100)),
    })
    expect(offsets(layout(view)).map(([x]) => x)).toEqual([40, 20])
  })

  it("centres the whole stack on the main axis", () => {
    const view = new LinearLayout({
      children: [box(10, 20), box(10, 20)],
      verticalAlign: "center",
      viewBox: ViewBox.strictSize(new Size(100, 100)),
    })
    expect(offsets(layout(view)).map(([, y]) => y)).toEqual([30, 50])
  })

  it("shares the space left between stretching children", () => {
    const left = box(20, 10)
    const middle = new View({ viewBox: new ViewBox("max", 10, 0, 10, Infinity, 10) })
    const right = new View({ viewBox: new ViewBox("max", 10, 0, 10, Infinity, 10) })
    const view = new HorizontalLayout({
      children: [left, middle, right],
      viewBox: ViewBox.strictSize(new Size(200, 10)),
    })
    const state = layout(view)
    expect(state.children!.map(child => child.localBounds.width)).toEqual([20, 90, 90])
    expect(offsets(state).map(([x]) => x)).toEqual([0, 20, 110])
  })

  it("skips hidden children", () => {
    const hidden = box(40, 40)
    hidden.visible = false
    const view = new LinearLayout({ children: [box(10, 10), hidden, box(10, 10)], gap: 5 })
    const state = layout(view, ViewBox.wrap())
    expect(state.children).toHaveLength(2)
    expect(state.localBounds.size).toEqual(new Size(10, 25))
  })

  it("follows a variable gap", () => {
    const view = new LinearLayout({ children: [box(10, 10), box(10, 10)], gap: 0 })
    expect(layout(view, ViewBox.wrap()).localBounds.height).toBe(20)
    const changed: number[] = []
    const subscription = view.onChanged.subscribe(() => changed.push(1))
    ;(view as unknown as { _gap: { value: number } })._gap.value = 10
    expect(changed).toHaveLength(1)
    expect(layout(view, ViewBox.wrap()).localBounds.height).toBe(30)
    subscription.dispose()
  })

  it("reverses the draw order on request, keeping positions", () => {
    const a = box(10, 10)
    const b = box(10, 10)
    const state = layout(new LinearLayout({ children: [a, b], reverseDrawOrder: true }), ViewBox.wrap())
    expect(state.children!.map(child => child.view)).toEqual([b, a])
    expect(offsets(state)).toEqual([
      [0, 10],
      [0, 0],
    ])
  })
})

describe("DrawState.shiftGlobal", () => {
  it("moves children only when they are read, and once however often the state is moved", () => {
    const screen = new RectBounds(0, 0, 1000, 1000)
    const leaf = new DrawStateImpl(new View(), Point.zero, new RectBounds(0, 0, 10, 10), ViewBox.max, true, screen)
    const shifts: Point[] = []
    const child: DrawState = {
      ...leaf,
      view: leaf.view,
      shiftGlobal(offset: Point) {
        shifts.push(offset)
        return leaf.shiftGlobal(offset)
      },
    }
    const parent = new DrawStateImpl(new View(), Point.zero, new RectBounds(0, 0, 10, 10), ViewBox.max, true, screen, [child], [Point.zero])
    const moved = parent.shiftGlobal(new Point(5, 0)).shiftGlobal(new Point(0, 7)).shiftGlobal(new Point(1, 1))
    expect(shifts).toEqual([])
    expect(moved.globalOffset).toEqual(new Point(6, 8))
    const children = moved.children!
    expect(shifts).toEqual([new Point(6, 8)])
    expect(children[0].globalOffset).toEqual(new Point(6, 8))
    expect(moved.children).toBe(children)
    expect(parent.shiftGlobal(new Point(2000, 0)).visibleInScreen).toBe(false)
  })
})
