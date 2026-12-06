// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import type { LayoutContext } from "../src/layouts/layout-context"
import { type FrameInfo, Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { type DrawState, View, type ViewOptions } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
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
    save: noop,
    restore: noop,
    clearRect: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
}

/** Counts its layouts. */
class Box extends View {
  layouts = 0
  override getDrawState(context: LayoutContext): DrawState | null {
    this.layouts++
    return super.getDrawState(context)
  }
}

/** Draws differently when hovered, read in doDraw. */
class HoverTint extends Box {
  tints = 0
  protected override doDraw(): void {
    if (this.hovered.value) this.tints++
  }
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0, isPrimary: true, pointerType: "mouse" })
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function setup(make: (options: ViewOptions) => Box) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  element.setPointerCapture = () => {}
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect)
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const surface = scene.createSurface()
  const nodes = surface.createLayer(0, { name: "nodes" })
  const boxes: Box[] = []
  for (let i = 0; i < 20; i++) {
    const box = make({ size: new Size(10, 10), location: new Point(i * 15, 0) })
    boxes.push(box)
    nodes.add(box)
  }
  const overlay = new Box({ size: new Size(10, 10), location: new Point(0, 200), hittable: false })
  surface.createLayer(1, { name: "overlay" }).add(overlay)
  const frameInfos: FrameInfo[] = []
  scene.onFrame.subscribe(info => frameInfos.push(info))
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  frameInfos.length = 0
  return { element, scene, boxes, overlay, flush, frameInfos }
}

describe("hover repaints", () => {
  it("hovering a plain view repaints nothing and lays out no layer", () => {
    const { element, scene, boxes, overlay, flush, frameInfos } = setup(options => new Box(options))
    const layoutsBefore = boxes[0].layouts + overlay.layouts
    element.dispatchEvent(pointer("pointermove", 5, 5))
    flush()
    expect(boxes[0].hovered.value).toBe(true)
    expect(frameInfos.flatMap(info => info.redrawnLayers)).toEqual([])
    expect(boxes[0].layouts + overlay.layouts).toBe(layoutsBefore)
    scene.dispose()
  })

  it("a hoverScale repaints the view's layer, and only it", () => {
    const { element, scene, overlay, flush, frameInfos } = setup(options => new Box({ ...options, hoverScale: 1.2 }))
    const overlayLayouts = overlay.layouts
    element.dispatchEvent(pointer("pointermove", 5, 5))
    flush()
    expect(frameInfos.flatMap(info => info.redrawnLayers)).toEqual(["nodes"])
    expect(overlay.layouts).toBe(overlayLayouts)
    scene.dispose()
  })

  it("a view that reads hovered while drawing repaints on hover", () => {
    const { element, scene, boxes, flush, frameInfos } = setup(options => new HoverTint(options))
    element.dispatchEvent(pointer("pointermove", 5, 5))
    flush()
    expect(frameInfos.flatMap(info => info.redrawnLayers)).toEqual(["nodes"])
    expect((boxes[0] as HoverTint).tints).toBe(1)
    scene.dispose()
  })
})
