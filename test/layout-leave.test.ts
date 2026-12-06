// @vitest-environment happy-dom
import { describe, expect, it } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { createPointerActionEvent } from "../src/input/pointer-action-event"
import { Layout } from "../src/layouts/layout"
import { LayoutContext } from "../src/layouts/layout-context"
import { ViewBox } from "../src/layouts/view-box"
import { View } from "../src/view"

describe("Layout pointer leave", () => {
  it("lets go of a hovered child below the one the pointer moved onto", () => {
    const left = new View({ size: new Size(50, 50), location: new Point(0, 0) })
    const right = new View({ size: new Size(50, 50), location: new Point(40, 0) })
    const layout = new Layout({ children: [left, right] })
    const context = { canvas: { width: 500, height: 500 }, getTransform: () => new DOMMatrix() } as unknown as CanvasRenderingContext2D
    const state = layout.getDrawState(new LayoutContext(context, ViewBox.max, Point.zero, new RectBounds(0, 0, 500, 500)))!
    const move = (x: number, y: number) =>
      createPointerActionEvent({
        context,
        type: "move",
        observeEvent: { button: -1, movement: Point.zero, altKey: false, ctrlKey: false, shiftKey: false, metaKey: false } as never,
        viewportPosition: new Point(x, y),
      })
    const views = state.children!.map(child => child.view)
    // Whichever is on top, hover the one that only it covers, then move into the overlap.
    const topIndex = views.length - 1
    const top = views[topIndex]
    const bottom = views[0]
    const onlyBottom = bottom === left ? new Point(10, 10) : new Point(80, 10)
    layout.handleMouseAction(move(onlyBottom.x, onlyBottom.y), state)
    expect(bottom.hovered.value).toBe(true)
    layout.handleMouseAction(move(45, 10), state)
    expect(top.hovered.value).toBe(true)
    expect(bottom.hovered.value).toBe(false)
  })
})

describe("hover across surfaces", () => {
  it("a view on a lower surface lets go when the pointer moves onto a surface above it, or off its surface", async () => {
    const { vi } = await import("vitest")
    const { Scene } = await import("../src/scene")
    const { FrameScheduler } = await import("../src/update/scheduler")
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      let transform = new DOMMatrix()
      return {
        canvas: this,
        getTransform: () => DOMMatrix.fromMatrix(transform),
        setTransform: (m: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
          transform = typeof m === "number" ? new DOMMatrix([m, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(m)
        },
        translate: (x: number, y: number) => {
          transform = transform.translate(x, y)
        },
        save() {},
        restore() {},
        clearRect() {},
        drawImage() {},
      } as unknown as CanvasRenderingContext2D
    } as never)
    const element = document.createElement("canvas")
    Object.defineProperty(element, "offsetWidth", { value: 400 })
    Object.defineProperty(element, "offsetHeight", { value: 300 })
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect)
    const frames: (() => void)[] = []
    const scene = new Scene(element.getContext("2d")!, { scheduler: new FrameScheduler({ requestFrame: f => frames.push(f) }) })
    const main = scene.createSurface()
    const inset = scene.createSurface({ order: 1, rect: new RectBounds(200, 0, 200, 300) })
    const under = new View({ size: new Size(400, 300) })
    main.createLayer().add(under)
    const onInset = new View({ size: new Size(50, 50) })
    inset.createLayer().add(onInset)
    while (frames.length > 0) frames.shift()!()
    const move = (x: number, y: number) =>
      element.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, pointerId: 1, isPrimary: true }))
    move(100, 100)
    expect(under.hovered.value).toBe(true)
    move(210, 10)
    expect(onInset.hovered.value).toBe(true)
    expect(under.hovered.value).toBe(false)
    move(100, 100)
    expect(onInset.hovered.value).toBe(false)
    expect(under.hovered.value).toBe(true)
    scene.dispose()
    vi.restoreAllMocks()
  })
})
