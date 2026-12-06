// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import type { LayerBitmapMode } from "../src/layer"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { type DrawState, View } from "../src/view"

/** A copy of one canvas into another. */
interface Copy {
  from: HTMLCanvasElement
  into: HTMLCanvasElement
}

function fakeContext(canvas: HTMLCanvasElement, copies: Copy[]): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const stack: DOMMatrix[] = []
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
    clearRect: noop,
    drawImage: (image: HTMLCanvasElement) => copies.push({ from: image, into: canvas }),
  } as unknown as CanvasRenderingContext2D
}

/** Records which canvas it was painted into, and with what transform. */
class Probe extends View {
  paints: { canvas: HTMLCanvasElement; transform: DOMMatrix }[] = []
  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    this.paints.push({ canvas: context.canvas, transform: context.getTransform() })
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function setup(mode?: LayerBitmapMode) {
  const copies: Copy[] = []
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this, copies)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const surface = scene.createSurface()
  const probes: Probe[] = []
  const layers = ["back", "middle", "front"].map((name, i) => {
    const layer = surface.createLayer(i, { name, bitmap: mode })
    const probe = new Probe({ size: new Size(10, 10), location: new Point(20 * i, 0) })
    layer.add(probe)
    probes.push(probe)
    return layer
  })
  const legend = new Probe({ size: new Size(10, 10), location: new Point(0, 0) })
  surface.createLayer(10, { name: "legend", attachCamera: false, bitmap: mode }).add(legend)
  const empty = surface.createLayer(11, { name: "empty", bitmap: mode })
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  const surfaceCanvas = surface.context.canvas
  /** The layer bitmaps copied into the surface since the last call. */
  const layerCopies = () => {
    const found = copies.filter(copy => copy.into === surfaceCanvas).map(copy => copy.from)
    copies.length = 0
    return found
  }
  const pan = () => {
    surface.camera.pan(new Point(5, 0))
    flush()
  }
  return { scene, surface, layers, probes, legend, empty, flush, layerCopies, pan, surfaceCanvas }
}

describe("layer bitmaps", () => {
  it("while the camera keeps moving, camera layers paint straight into the surface instead of being copied in", () => {
    const { scene, probes, legend, layerCopies, pan, surfaceCanvas } = setup()
    pan()
    layerCopies()
    for (const probe of probes) probe.paints.length = 0
    pan()
    pan()
    // Only the screen-fixed legend, which did not change, is still copied in.
    const legendBitmap = legend.paints[0].canvas
    expect(layerCopies()).toEqual([legendBitmap, legendBitmap])
    probes.forEach((probe, i) => {
      expect(probe.paints.map(paint => paint.canvas)).toEqual([surfaceCanvas, surfaceCanvas])
      // Painted with the camera's transform (three 5-unit pans), as into its own bitmap, at its location.
      expect(probe.paints[1].transform.e).toBe(15 + 20 * i)
    })
    scene.dispose()
  })

  it("keeps the bitmaps of layers that did not change, and paints one again after it went into the surface", () => {
    const { scene, probes, layerCopies, pan, flush, surfaceCanvas } = setup()
    pan()
    pan()
    pan()
    layerCopies()
    for (const probe of probes) probe.paints.length = 0
    // The pan is over; one view changes, as a hover does.
    probes[2].alpha = 0.5
    flush()
    // The layers that did not change are painted into their bitmaps once more, then reused.
    expect(probes[0].paints).toHaveLength(1)
    expect(probes[0].paints[0].canvas).not.toBe(surfaceCanvas)
    layerCopies()
    probes[2].alpha = 0.6
    flush()
    probes[2].alpha = 0.7
    flush()
    expect(probes[0].paints).toHaveLength(1)
    expect(probes[1].paints).toHaveLength(1)
    expect(layerCopies().length).toBeGreaterThanOrEqual(2)
    scene.dispose()
  })

  it("does not copy in a layer that drew nothing", () => {
    const { scene, empty, layerCopies, pan } = setup()
    const emptyCanvas = (empty as unknown as { context: CanvasRenderingContext2D }).context.canvas
    pan()
    expect(layerCopies()).not.toContain(emptyCanvas)
    scene.dispose()
  })

  it('"always" copies every layer in on every frame of a pan', () => {
    const { scene, probes, layerCopies, pan, surfaceCanvas } = setup("always")
    pan()
    pan()
    layerCopies()
    pan()
    expect(layerCopies()).toHaveLength(4)
    for (const probe of probes) {
      expect(probe.paints.every(paint => paint.canvas !== surfaceCanvas)).toBe(true)
    }
    scene.dispose()
  })

  it('"never" paints into the surface every time it redraws, whichever layer changed', () => {
    const { scene, probes, legend, layerCopies, flush, surfaceCanvas } = setup("never")
    layerCopies()
    const paintsBefore = probes[0].paints.length
    probes[2].alpha = 0.5
    flush()
    expect(layerCopies()).toEqual([])
    expect(probes[0].paints).toHaveLength(paintsBefore + 1)
    expect(probes[0].paints.at(-1)?.canvas).toBe(surfaceCanvas)
    expect(legend.paints.at(-1)?.canvas).toBe(surfaceCanvas)
    scene.dispose()
  })
})
