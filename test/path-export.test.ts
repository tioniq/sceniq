// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { polylinePath } from "../src/geo/path"
import { Point } from "../src/geo/point"
import { PathView } from "../src/drawables/shape/path"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"

/** What a constant-width path set while stroking: its width, its dashes and its arrowhead's points. */
interface Stroke {
  /** Device pixels per unit when it stroked. */
  scale: number
  lineWidth: number
  dash: number[]
  /** The arrowhead's corners and tip, in units. */
  arrow: [number, number][]
}

function fakeContext(canvas: HTMLCanvasElement, strokes: Stroke[]): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const stack: DOMMatrix[] = []
  let current: Stroke | null = null
  let points: [number, number][] = []
  const noop = () => {}
  const context = {
    canvas,
    globalAlpha: 1,
    lineWidth: 1,
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
    scale: (x: number, y: number) => {
      transform = transform.scale(x, y)
    },
    save: () => stack.push(transform),
    restore: () => {
      transform = stack.pop() ?? transform
    },
    clearRect: noop,
    drawImage: noop,
    beginPath: () => {
      points = []
    },
    moveTo: (x: number, y: number) => points.push([x, y]),
    lineTo: (x: number, y: number) => points.push([x, y]),
    closePath: noop,
    setLineDash: (dash: number[]) => {
      if (dash.length > 0) {
        current = { scale: Math.hypot(transform.a, transform.b), lineWidth: context.lineWidth, dash, arrow: [] }
      }
    },
    stroke: () => {
      if (current) {
        current.lineWidth = context.lineWidth
        strokes.push(current)
      }
    },
    fill: () => {
      // The filled arrowhead after the stroke.
      if (current) {
        current.arrow = points
        current = null
      }
    },
  }
  return context as unknown as CanvasRenderingContext2D
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

describe("PathView with constantScreenWidth in an export", () => {
  it("keeps its width, dashes and arrowheads in proportion to everything else at any export scale", () => {
    const strokes: Stroke[] = []
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return fakeContext(this, strokes)
    } as never)
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:")
    const element = document.createElement("canvas")
    Object.defineProperty(element, "offsetWidth", { value: 400 })
    Object.defineProperty(element, "offsetHeight", { value: 300 })
    document.body.appendChild(element)
    const frames: (() => void)[] = []
    const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
    const scene = new Scene(element.getContext("2d")!, { scheduler })
    const surface = scene.createSurface()
    surface.createLayer(0).add(
      new PathView({
        path: polylinePath([new Point(10, 10), new Point(200, 10)]),
        lineWidth: 2,
        lineDash: [6, 3],
        endArrow: { size: 10 },
        constantScreenWidth: true,
      }),
    )
    surface.camera.zoomTo(1.5)
    while (frames.length > 0) frames.shift()!()
    const onScreen = strokes.at(-1)!
    expect(onScreen.scale).toBeCloseTo(1.5)

    scene.toDataURL({ scale: 2 })
    const exported = strokes.at(-1)!
    // Drawn twice as large: every unit is twice the device pixels, and the stroke the same units.
    expect(exported.scale).toBeCloseTo(3)
    expect(exported.lineWidth).toBeCloseTo(onScreen.lineWidth)
    expect(exported.dash[0]).toBeCloseTo(onScreen.dash[0])
    expect(exported.dash[1]).toBeCloseTo(onScreen.dash[1])
    expect(exported.arrow).toHaveLength(3)
    exported.arrow.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(onScreen.arrow[i][0])
      expect(y).toBeCloseTo(onScreen.arrow[i][1])
    })
    // On screen, 2 CSS pixels wide at a device pixel ratio of 1: 2 / 1.5 units.
    expect(onScreen.lineWidth).toBeCloseTo(2 / 1.5)
    scene.dispose()
  })
})
