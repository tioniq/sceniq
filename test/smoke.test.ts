// @vitest-environment happy-dom
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Imports the built ESM bundle the way a plain browser app (Vite, no Node shims) would, with no
 * `global`: the source once read `global.document`, which throws outside Node and Next.js.
 * Run `npm run build` first; `npm run test:smoke` does both.
 */
const dist = resolve(__dirname, "../dist")
const built = existsSync(resolve(dist, "index.js"))
if (!built) {
  if (process.env.npm_lifecycle_event === "test:smoke") {
    throw new Error("dist/index.js is missing: run npm run build first")
  }
  console.warn("Skipping the dist smoke test: run npm run build first (or npm run test:smoke)")
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let transform = new DOMMatrix()
  const noop = () => {}
  return {
    canvas,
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
    rotate: noop,
    save: noop,
    restore: noop,
    clearRect: noop,
    drawImage: noop,
    fillText: noop,
    beginPath: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    rect: noop,
    roundRect: noop,
    moveTo: noop,
    lineTo: noop,
    bezierCurveTo: noop,
    quadraticCurveTo: noop,
    setLineDash: noop,
    measureText: (text: string) => ({ width: text.length * 7, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 3 }),
  } as unknown as CanvasRenderingContext2D
}

describe.skipIf(!built)("built ESM bundle in a browser-like environment", () => {
  it("contains no reference to Node's global", () => {
    for (const file of ["index.js", "svg/index.js", "react/index.js"]) {
      const code = readFileSync(resolve(dist, file), "utf8")
      expect(code).not.toMatch(/\bglobal\.(document|window)/)
    }
  })

  it("imports without `global` and without touching the DOM", async () => {
    vi.stubGlobal("global", undefined)
    const createElement = vi.spyOn(document, "createElement")
    const fontsListener = document.fonts ? vi.spyOn(document.fonts, "addEventListener") : null
    const lib = await import(/* @vite-ignore */ pathToFileURL(resolve(dist, "index.js")).href)
    const svg = await import(/* @vite-ignore */ pathToFileURL(resolve(dist, "svg/index.js")).href)
    expect(typeof lib.Scene).toBe("function")
    expect(typeof lib.TextView).toBe("function")
    expect(typeof svg.parseSvg).toBe("function")
    expect(createElement).not.toHaveBeenCalled()
    expect(fontsListener?.mock.calls.length ?? 0).toBe(0)
  })

  it("draws a scene with text and a path", async () => {
    vi.stubGlobal("global", undefined)
    const frames: FrameRequestCallback[] = []
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
      return fakeContext(this)
    } as never)
    const lib = await import(/* @vite-ignore */ pathToFileURL(resolve(dist, "index.js")).href)
    const scheduler = new lib.FrameScheduler({ requestFrame: (callback: FrameRequestCallback) => frames.push(callback) })
    const element = document.createElement("canvas")
    // happy-dom does no layout, so the CSS size the scene measures is given by hand.
    Object.defineProperty(element, "offsetWidth", { value: 200 })
    Object.defineProperty(element, "offsetHeight", { value: 100 })
    document.body.appendChild(element)
    const scene = new lib.Scene(element.getContext("2d"), { scheduler })
    const surface = scene.createSurface({ rect: new lib.RectBounds(0, 0, 200, 100) })
    const layer = surface.createLayer(0)
    const text = new lib.TextView({ text: "Hello canvas", location: new lib.Point(4, 4) })
    const path = new lib.PathView({ path: lib.cubicPath(new lib.Point(0, 0), new lib.Point(50, 0), new lib.Point(50, 80), new lib.Point(100, 80)), endArrow: true })
    layer.add(text)
    layer.add(path)
    let draws = 0
    surface.onDraw.subscribe(() => draws++)
    while (frames.length > 0) frames.shift()!(0)
    expect(draws).toBeGreaterThan(0)
    expect(element.style.touchAction).toBe("none")
    scene.dispose()
    element.remove()
  })
})
