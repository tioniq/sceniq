import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { Layer, relayoutAllViews } from "./layer"
import type { Surface } from "./surface"
import type { SurfaceDrawState } from "./scene"
import { type DrawState, View } from "./view"
import type { LayoutContext } from "./layouts/layout-context"
import { Layout } from "./layouts/layout"
import { Point } from "./geo/point"
import { Size } from "./geo/size"
import { Vary } from "@tioniq/eventiq"

/** The part of DOMMatrix a layer and a layout context use: scale `a`/`d` and translation `e`/`f`. */
class FakeMatrix {
  constructor(
    public a = 1,
    public b = 0,
    public c = 0,
    public d = 1,
    public e = 0,
    public f = 0
  ) {}

  translate(): FakeMatrix {
    return new FakeMatrix(this.a, this.b, this.c, this.d, this.e, this.f)
  }

  invertSelf(): FakeMatrix {
    const a = 1 / this.a
    const d = 1 / this.d
    return new FakeMatrix(a, 0, 0, d, -this.e * a, -this.f * d)
  }

  transformPoint(point: { x: number; y: number }): { x: number; y: number } {
    return { x: this.a * point.x + this.e, y: this.d * point.y + this.f }
  }
}

/** A 1000 x 600 canvas whose camera is set with `look`. */
function fakeContext() {
  let matrix = new FakeMatrix()
  const context = {
    canvas: { width: 1000, height: 600 },
    getTransform: () => matrix.translate(),
    setTransform: (m: FakeMatrix | number) => {
      if (m instanceof FakeMatrix) {
        matrix = m.translate()
      }
    },
    save: () => {},
    restore: () => {},
    clearRect: () => {},
    translate: () => {},
    drawImage: () => {},
  }
  return {
    context: context as unknown as CanvasRenderingContext2D,
    /** Scene point (x, y) at the top-left corner of the canvas, at `scale` canvas pixels per unit. */
    look(x: number, y: number, scale = 1) {
      matrix = new FakeMatrix(scale, 0, 0, scale, -x * scale, -y * scale)
    },
  }
}

/** A box that counts its layouts and paints. */
class Box extends View {
  layouts = 0
  paints = 0

  constructor(location: Vary<Point>, size = new Size(100, 100)) {
    super({ location, size })
  }

  override getDrawState(context: LayoutContext): DrawState | null {
    this.layouts++
    return super.getDrawState(context)
  }

  override draw(): void {
    this.paints++
  }
}

const drawState = (): SurfaceDrawState =>
  ({ surface: {} as Surface, scene: {}, time: 0, type: "draw", layerDrawStates: [] }) as unknown as SurfaceDrawState

/** The surface's bitmap the layer is drawn into. */
const target = fakeContext().context

let restoreGlobals: () => void = () => {}

beforeAll(() => {
  const g = globalThis as Record<string, unknown>
  const hadWindow = "window" in g
  const hadPoint = "DOMPoint" in g
  if (!hadWindow) g.window = { performance }
  if (!hadPoint) {
    g.DOMPoint = class {
      constructor(
        public x: number,
        public y: number
      ) {}
    }
  }
  restoreGlobals = () => {
    if (!hadWindow) delete g.window
    if (!hadPoint) delete g.DOMPoint
  }
})

afterAll(() => restoreGlobals())

function setup(skipOffscreenLayout = true) {
  const fake = fakeContext()
  const layer = new Layer({} as Surface, fake.context, "test", { skipOffscreenLayout })
  const near = new Box(new Vary(new Point(100, 100)))
  const farLocation = new Vary(new Point(5000, 100))
  const far = new Box(farLocation)
  layer.addComponent(near)
  layer.addComponent(far)
  const draw = () => layer.draw(drawState(), target)
  return { fake, layer, near, far, farLocation, draw }
}

describe("Layer with skipOffscreenLayout", () => {
  it("lays out a view well off screen once and then keeps its layout while the camera moves", () => {
    const { fake, near, far, draw } = setup()
    draw()
    expect(far.layouts).toBe(1)
    for (let x = 10; x <= 100; x += 10) {
      fake.look(x, 0)
      draw()
    }
    expect(far.layouts).toBe(1)
    expect(far.paints).toBe(0)
    expect(near.layouts).toBe(11)
    expect(near.paints).toBe(11)
  })

  it("lays a view out again as soon as it changes, wherever it is", () => {
    const { far, farLocation, draw } = setup()
    draw()
    draw()
    expect(far.layouts).toBe(1)
    farLocation.value = new Point(6000, 100)
    draw()
    expect(far.layouts).toBe(2)
    draw()
    expect(far.layouts).toBe(2)
  })

  it("lays out and paints a view once the camera reaches it", () => {
    const { fake, far, draw } = setup()
    draw()
    fake.look(4800, 0)
    draw()
    expect(far.layouts).toBe(2)
    expect(far.paints).toBe(1)
  })

  it("starts laying out a view before it comes on screen", () => {
    const { fake, far, draw } = setup()
    draw()
    // The screen ends at 4900, a quarter of its width short of the view: inside the margin.
    fake.look(3900, 0)
    draw()
    expect(far.layouts).toBe(2)
    expect(far.paints).toBe(0)
  })

  it("does not leave a view painted after the camera jumps away from it", () => {
    const { fake, near, draw } = setup()
    draw()
    expect(near.paints).toBe(1)
    fake.look(20000, 0)
    draw()
    const layoutsAfterJump = near.layouts
    draw()
    expect(near.layouts).toBe(layoutsAfterJump)
    expect(near.paints).toBe(1)
    // and it is painted again on the way back
    fake.look(0, 0)
    draw()
    expect(near.paints).toBe(2)
  })

  it("lays everything out again after the zoom changes by half or more", () => {
    const { fake, far, draw } = setup()
    draw()
    fake.look(0, 0, 1.2)
    draw()
    expect(far.layouts).toBe(1)
    fake.look(0, 0, 1.6)
    draw()
    expect(far.layouts).toBe(2)
  })

  it("judges a layout by its children, wherever the layout's own box is", () => {
    const fake = fakeContext()
    const layer = new Layer({} as Surface, fake.context, "test", { skipOffscreenLayout: true })
    const child = new Box(new Vary(new Point(5000, 0)))
    layer.addComponent(new Layout({ children: [child] }))
    const draw = () => layer.draw(drawState(), target)
    draw()
    draw()
    expect(child.layouts).toBe(1)
    fake.look(4950, 0)
    draw()
    expect(child.layouts).toBe(2)
    expect(child.paints).toBe(1)
  })
})

describe("Layer with skipOffscreenLayout, changes around a frame", () => {
  it("does not lose a change made between a view's layout and the paint pass", () => {
    const fake = fakeContext()
    const layer = new Layer({} as Surface, fake.context, "test", { skipOffscreenLayout: true })
    const farLocation = new Vary(new Point(5000, 100))
    const far = new Box(farLocation)
    // Paints before `far` in the paint pass, after `far` was laid out, and moves it: the change
    // lands while `far` is still dirty, and the paint pass then clears the flag.
    class Mover extends Box {
      override draw(): void {
        super.draw()
        farLocation.value = new Point(5200, 100)
      }
    }
    const mover = new Mover(new Vary(new Point(0, 0)))
    layer.addComponent(mover, 1)
    layer.addComponent(far, 2)
    layer.draw(drawState(), target)
    expect(far.layouts).toBe(1)
    fake.look(10, 0)
    layer.draw(drawState(), target)
    expect(far.layouts).toBe(2)
  })

  it("lays everything out again after relayoutAllViews, which fonts loading calls", () => {
    const { fake, far, draw } = setup()
    draw()
    fake.look(10, 0)
    draw()
    expect(far.layouts).toBe(1)
    relayoutAllViews()
    fake.look(20, 0)
    draw()
    expect(far.layouts).toBe(2)
    fake.look(30, 0)
    draw()
    expect(far.layouts).toBe(2)
  })
})

describe("Layer without skipOffscreenLayout", () => {
  it("lays out every view on every frame", () => {
    const { fake, far, draw } = setup(false)
    draw()
    fake.look(10, 0)
    draw()
    fake.look(20, 0)
    draw()
    expect(far.layouts).toBe(3)
  })
})
