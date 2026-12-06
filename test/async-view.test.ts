// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest"
import { AsyncView } from "../src/async/async-view"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { createPointerActionEvent } from "../src/input/pointer-action-event"
import type { PointerObserveEvent } from "../src/input/pointer-observer"
import { HorizontalLayout } from "../src/layouts/horizontal-layout"
import { Layout } from "../src/layouts/layout"
import { LayoutContext } from "../src/layouts/layout-context"
import { VerticalLayout } from "../src/layouts/vertical-layout"
import { ViewBox } from "../src/layouts/view-box"
import { type DrawState, View } from "../src/view"

function recordingContext() {
  let transform = new DOMMatrix()
  return {
    canvas: { width: 1000, height: 1000 },
    globalAlpha: 1,
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (m: DOMMatrix) => {
      transform = DOMMatrix.fromMatrix(m)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
  } as unknown as CanvasRenderingContext2D
}

const screen = new RectBounds(0, 0, 1000, 1000)

class Box extends View {
  drawnAt: Point[] = []
  protected override doDraw(context: CanvasRenderingContext2D): void {
    const m = context.getTransform()
    this.drawnAt.push(new Point(m.e, m.f))
  }
}

function box(width: number, height: number, onClick?: () => void): Box {
  return new Box({ size: new Size(width, height), onClick })
}

function press(context: CanvasRenderingContext2D, type: "down" | "up", x: number, y: number) {
  const observeEvent = { button: 0, buttons: type === "down" ? 1 : 0, pointerId: 1 } as unknown as PointerObserveEvent
  return createPointerActionEvent({ context, type, observeEvent, viewportPosition: new Point(x, y) })
}

describe("Layout.getDrawBounds", () => {
  it("measures its children", () => {
    const layout = new Layout({ children: [box(30, 20), box(10, 40)] })
    expect(layout.getDrawBounds(ViewBox.max).size).toEqual(new Size(30, 40))
  })

  it("measures an empty layout", () => {
    expect(new Layout().getDrawBounds(ViewBox.wrap(5, 6)).size).toEqual(new Size(5, 6))
  })

  it("measures a linear layout without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const row = new HorizontalLayout({ gap: 5, children: [box(30, 20), box(10, 40)] })
    expect(row.getDrawBounds(ViewBox.max).size).toEqual(new Size(45, 40))
    const column = new VerticalLayout({ gap: 2, children: [box(30, 20), box(10, 40)] })
    expect(column.getDrawBounds(ViewBox.max).size).toEqual(new Size(30, 62))
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe("AsyncView", () => {
  it("lays out, draws and forwards input to a loaded layout", async () => {
    let clicks = 0
    const first = box(30, 20)
    const second = box(30, 20, () => clicks++)
    const loaded = new VerticalLayout({ children: [first, second] })
    const view = new AsyncView({ view: Promise.resolve(loaded), placeholder: box(5, 5) })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    await Promise.resolve()
    await Promise.resolve()
    expect(changed).toHaveBeenCalled()

    const context = recordingContext()
    const state = view.getDrawState(new LayoutContext(context, ViewBox.max, Point.zero, screen)) as DrawState
    expect(state.view).toBe(view)
    expect(state.localBounds.size).toEqual(new Size(30, 40))
    expect(view.getDrawBounds(ViewBox.max).size).toEqual(new Size(30, 40))

    view.draw(context, state)
    expect(first.drawnAt).toEqual([new Point(0, 0)])
    expect(second.drawnAt).toEqual([new Point(0, 20)])

    expect(view.handleMouseAction(press(context, "down", 10, 30), state)).toBe(true)
    view.handleMouseAction(press(context, "up", 10, 30), state)
    expect(clicks).toBe(1)
  })

  it("shows the placeholder until the view arrives", () => {
    const placeholder = box(5, 5)
    const view = new AsyncView({ view: new Promise<View>(() => {}), placeholder })
    const context = recordingContext()
    const state = view.getDrawState(new LayoutContext(context, ViewBox.max, Point.zero, screen)) as DrawState
    expect(state.localBounds.size).toEqual(new Size(5, 5))
    view.draw(context, state)
    expect(placeholder.drawnAt).toHaveLength(1)
  })
})
