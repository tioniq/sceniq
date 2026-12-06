// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { FrameStatsMonitor } from "../src/diagnostics/frame-stats"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { ViewBox } from "../src/layouts/view-box"
import { type FrameInfo, Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"

function fakeContext(canvas: HTMLCanvasElement, log: string[]): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const stack: DOMMatrix[] = []
  const noop = () => {}
  return {
    canvas,
    getTransform: () => new DOMMatrix([transform.a, transform.b, transform.c, transform.d, transform.e, transform.f]),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : new DOMMatrix([a.a, a.b, a.c, a.d, a.e, a.f])
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
    save: () => stack.push(transform),
    restore: () => {
      transform = stack.pop() ?? transform
    },
    clearRect: noop,
    fillRect: (...args: number[]) => log.push(`fillRect ${args.join(",")}`),
    drawImage: (image: HTMLCanvasElement) => log.push(`drawImage ${image.width}x${image.height}`),
    set fillStyle(value: string) {
      log.push(`fillStyle ${value}`)
    },
  } as unknown as CanvasRenderingContext2D
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

/** Records the device pixels per unit each time it draws. */
class Probe extends View {
  scales: number[] = []
  protected override doDraw(context: CanvasRenderingContext2D): void {
    const t = context.getTransform()
    this.scales.push(Math.hypot(t.a, t.b))
  }
}

function setup() {
  const log: string[] = []
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this, log)
  } as never)
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockImplementation(function (this: HTMLCanvasElement, type?: string) {
    return `data:${type};${this.width}x${this.height}`
  })
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback: BlobCallback, type?: string) {
    callback(new Blob([`${this.width}x${this.height}`], { type }))
  })
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const surface = scene.createSurface({ name: "main" })
  const layer = surface.createLayer(0, { name: "shapes" })
  const fixed = surface.createLayer(1, { name: "hud", attachCamera: false })
  const probe = new Probe({ viewBox: ViewBox.strictSize(new Size(50, 50)), location: new Point(10, 10) })
  const hud = new Probe({ viewBox: ViewBox.strictSize(new Size(50, 50)) })
  layer.add(probe)
  fixed.add(hud)
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  return { element, scene, surface, probe, hud, flush, log }
}

describe("Scene export", () => {
  it("exports the scene as it is on screen", () => {
    const { scene } = setup()
    expect(scene.toDataURL()).toBe("data:image/png;400x300")
  })

  it("draws again at a larger scale, every layer following it, and puts the canvas back", () => {
    const { scene, element, probe, hud, surface } = setup()
    surface.camera.zoomTo(1.5)
    const url = scene.toDataURL({ scale: 3, type: "image/jpeg", quality: 0.8 })
    expect(url).toBe("data:image/jpeg;1200x900")
    // The view in the camera's layer drew at 1.5 × 3, the screen-fixed one at 3.
    expect(probe.scales).toContain(4.5)
    expect(hud.scales).toContain(3)
    expect(element.width).toBe(400)
    expect(element.height).toBe(300)
    expect(surface.camera.currentZoom.value).toBeCloseTo(1.5)
    expect(surface.camera.matrix.a).toBeCloseTo(1.5)
    expect(scene.dpr.value).toBe(1)
  })

  it("fills a background under the scene when asked", () => {
    const { scene, log } = setup()
    log.length = 0
    scene.toDataURL({ background: "#fff" })
    expect(log).toContain("fillStyle #fff")
    expect(log).toContain("fillRect 0,0,400,300")
  })

  it("resolves a blob", async () => {
    const { scene } = setup()
    const blob = await scene.toBlob({ scale: 2 })
    expect(await blob.text()).toBe("800x600")
    expect(blob.type).toBe("image/png")
  })

  it("shrinks a scale the browser could not hold, and rejects nonsense", () => {
    const { scene } = setup()
    expect(scene.toDataURL({ scale: 1000 })).toBe("data:image/png;16384x12288")
    expect(() => scene.toDataURL({ scale: 0 })).toThrow(RangeError)
  })
})

describe("Scene.onFrame and FrameStatsMonitor", () => {
  it("reports each frame: time and the layers drawn again", () => {
    const { scene, probe, flush } = setup()
    const frames: FrameInfo[] = []
    scene.onFrame.subscribe(frame => frames.push(frame))
    probe.location = new Point(20, 20)
    flush()
    expect(frames).toHaveLength(1)
    expect(frames[0].redrawnLayers).toEqual(["shapes"])
    expect(frames[0].surfaces[0].name).toBe("main")
    expect(frames[0].surfaces[0].layers.map(l => [l.name, l.drawn])).toEqual([
      ["shapes", true],
      ["hud", false],
    ])
    expect(frames[0].time).toBeGreaterThanOrEqual(0)
  })

  it("sums frames into fps, frame time and redrawn layers on a timer, and goes idle", () => {
    const { scene, probe, flush } = setup()
    let time = 0
    let tick: (() => void) | null = null
    const monitor = new FrameStatsMonitor(scene, {
      now: () => time,
      setInterval: callback => {
        tick = callback
        return 1
      },
      clearInterval: () => {},
    })
    let changes = 0
    monitor.stats.subscribe(() => changes++)
    for (let i = 0; i < 30; i++) {
      time += 16
      probe.location = new Point(i, 0)
      flush()
    }
    tick!()
    expect(monitor.stats.value.fps).toBe(30)
    expect(monitor.stats.value.frames).toBe(30)
    expect(monitor.stats.value.redrawnLayers).toEqual(["shapes"])
    time += 2000
    tick!()
    expect(monitor.stats.value.fps).toBe(0)
    expect(monitor.stats.value.frames).toBe(30)
    const before = changes
    tick!()
    // Idle and unchanged: the variable does not change, so nothing bound to it redraws.
    expect(changes).toBe(before)
    monitor.dispose()
  })
})
