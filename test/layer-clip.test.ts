// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { RectBounds } from "../src/graphics/rect-bounds"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { type DrawState, View } from "../src/view"

/** A context that records its transform and the clip rectangles set on it, in device pixels. */
function fakeContext(canvas: HTMLCanvasElement, clips: { canvas: HTMLCanvasElement; rect: number[] }[]): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const stack: DOMMatrix[] = []
  let path: number[] = []
  const noop = () => {}
  return {
    canvas,
    globalAlpha: 1,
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
    beginPath: () => {
      path = []
    },
    rect: (x: number, y: number, w: number, h: number) => {
      const p = transform.transformPoint(new DOMPoint(x, y))
      path = [p.x, p.y, w * transform.a, h * transform.d]
    },
    clip: () => clips.push({ canvas, rect: path }),
    clearRect: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
}

/** Records where it was painted, and takes clicks. */
class Probe extends View {
  paints: DOMMatrix[] = []
  clicks = 0
  constructor(location: Point) {
    super({ size: new Size(20, 20), location, onClick: () => this.clicks++ })
  }
  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    this.paints.push(context.getTransform())
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ""
})

function setup(dpr = 1) {
  const clips: { canvas: HTMLCanvasElement; rect: number[] }[] = []
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this, clips)
  } as never)
  vi.stubGlobal("devicePixelRatio", dpr)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  element.setPointerCapture = () => {}
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} } as DOMRect)
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  const click = (x: number, y: number) => {
    const init = { pointerId: 1, clientX: x, clientY: y, button: 0, isPrimary: true, pointerType: "mouse", bubbles: true }
    element.dispatchEvent(new PointerEvent("pointerdown", init))
    element.dispatchEvent(new PointerEvent("pointerup", init))
  }
  return { scene, clips, flush, click }
}

describe("layer clip and scroll", () => {
  it("shifts a screen layer's content by its scroll, and repaints when the scroll changes", () => {
    const { scene, flush } = setup()
    const surface = scene.createSurface()
    const scroll = createVar(new Point(0, 0))
    const layer = surface.createLayer(0, { attachCamera: false, scroll })
    const probe = new Probe(new Point(10, 100))
    layer.add(probe)
    flush()
    expect(probe.paints.at(-1)!.f).toBe(100)
    scroll.value = new Point(0, 40)
    flush()
    expect(probe.paints.at(-1)!.f).toBe(60)
    scene.dispose()
  })

  it("clips painting to its rectangle in device pixels", () => {
    const { scene, flush, clips } = setup()
    const surface = scene.createSurface()
    const clip = createVar<RectBounds | null>(new RectBounds(0, 24, 400, 276))
    surface.createLayer(0, { attachCamera: false, clip }).add(new Probe(new Point(10, 100)))
    flush()
    expect(clips.at(-1)!.rect).toEqual([0, 24, 400, 276])
    clip.value = new RectBounds(0, 30, 400, 270)
    flush()
    expect(clips.at(-1)!.rect).toEqual([0, 30, 400, 270])
    const count = clips.length
    clip.value = null
    flush()
    expect(clips.length).toBe(count)
    scene.dispose()
  })

  it("scales the clip and the scroll by the device pixel ratio", () => {
    const { scene, flush, clips } = setup(2)
    const surface = scene.createSurface()
    const layer = surface.createLayer(0, { attachCamera: false, clip: new RectBounds(0, 24, 400, 276), scroll: new Point(0, 10) })
    const probe = new Probe(new Point(0, 100))
    layer.add(probe)
    flush()
    expect(clips.at(-1)!.rect).toEqual([0, 48, 800, 552])
    expect(probe.paints.at(-1)!.f).toBe(180)
    scene.dispose()
  })

  it("hit-tests through the scroll, and not outside the clip", () => {
    const { scene, flush, click } = setup()
    const surface = scene.createSurface()
    const scroll = createVar(new Point(0, 50))
    const layer = surface.createLayer(0, { attachCamera: false, scroll, clip: new RectBounds(0, 24, 400, 276) })
    // Drawn at y 100 - 50 = 50 on screen.
    const probe = new Probe(new Point(10, 100))
    // Drawn at y 30 - 50 = -20: scrolled under the header, outside the clip.
    const hidden = new Probe(new Point(10, 30))
    layer.addComponents([probe, hidden])
    flush()
    click(15, 55)
    expect(probe.clicks).toBe(1)
    scroll.value = new Point(0, 15)
    flush()
    // Now at y 15 to 35 on screen; the top part, above the clip at 24, does not take clicks.
    click(15, 20)
    expect(hidden.clicks).toBe(0)
    click(15, 30)
    expect(hidden.clicks).toBe(1)
    scene.dispose()
  })

  it("puts the scroll in front of the camera for a camera layer", () => {
    const { scene, flush } = setup()
    const surface = scene.createSurface()
    const layer = surface.createLayer(0, { scroll: new Point(0, 10) })
    const probe = new Probe(new Point(0, 0))
    layer.add(probe)
    surface.camera.zoomTo(2)
    flush()
    const transform = probe.paints.at(-1)!
    expect(transform.a).toBe(2)
    expect(transform.f).toBe(-10)
    scene.dispose()
  })
})
