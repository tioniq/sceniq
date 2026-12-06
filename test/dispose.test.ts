// @vitest-environment happy-dom
import { DisposableAction, type Disposiq } from "@tioniq/disposiq"
import { Vary } from "@tioniq/eventiq"
import { act, createElement, StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { SceneCanvas, useScene } from "../src/react"
import { Scene } from "../src/scene"
import { Surface } from "../src/surface"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"
import { attachZoomPan } from "../src/zoom-pan"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

/** A variable that counts its live subscriptions. */
class CountingVar<T> extends Vary<T> {
  live = 0

  override subscribe(callback: (value: T) => void): Disposiq {
    return this._count(super.subscribe(callback))
  }

  override subscribeSilent(callback: (value: T) => void): Disposiq {
    return this._count(super.subscribeSilent(callback))
  }

  private _count(subscription: Disposiq): Disposiq {
    this.live++
    let disposed = false
    return new DisposableAction(() => {
      if (disposed) return
      disposed = true
      this.live--
      subscription.dispose()
    })
  }
}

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
    save: noop,
    restore: noop,
    clearRect: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
}

/** Counts listeners added to and removed from canvases and the window. */
function trackListeners() {
  let added = 0
  let removed = 0
  let proto: object | null = document.createElement("canvas")
  while (proto && !Object.prototype.hasOwnProperty.call(proto, "addEventListener")) {
    proto = Object.getPrototypeOf(proto)
  }
  // React's own listeners on its root container are not ours to count.
  const counted = (target: EventTarget) => target === window || (target as Element).tagName === "CANVAS"
  const targets = [proto as EventTarget, window as EventTarget]
  for (const target of targets) {
    const add = target.addEventListener
    const remove = target.removeEventListener
    vi.spyOn(target, "addEventListener").mockImplementation(function (this: EventTarget, ...args) {
      if (counted(this)) added++
      return add.apply(this, args as never)
    })
    vi.spyOn(target, "removeEventListener").mockImplementation(function (this: EventTarget, ...args) {
      if (counted(this)) removed++
      return remove.apply(this, args as never)
    })
  }
  return { live: () => added - removed }
}

const scheduler = new FrameScheduler({ requestFrame: () => {} })

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

/** Builds a scene the way an app does: a view bound to a module-level variable, with a mount hook. */
function build(scene: Scene, location: CountingVar<Point>, mounted: { count: number }) {
  const surface = scene.createSurface()
  const layer = surface.createLayer()
  layer.add(
    new View({
      location,
      size: new Size(10, 10),
      onMounted: () => {
        mounted.count++
        return () => mounted.count--
      },
    }),
  )
  surface.createLayer(1).add(new View({ location, size: new Size(4, 4) }))
  // The zoom-pan controller's disposable is dropped on purpose, as the README's quick start once did.
  attachZoomPan(scene, surface, { inertia: true })
  return { surface, layer }
}

describe("dispose", () => {
  it("disposing a scene detaches every view, runs mount cleanups and releases the layer bitmaps", () => {
    const location = new CountingVar(Point.zero)
    const mounted = { count: 0 }
    const canvas = document.createElement("canvas")
    const scene = new Scene(canvas.getContext("2d")!, { scheduler })
    const { surface, layer } = build(scene, location, mounted)
    expect(location.live).toBe(2)
    expect(mounted.count).toBe(1)
    surface.size = new Size(100, 80)
    const layerCanvas = (layer as unknown as { context: CanvasRenderingContext2D }).context.canvas
    expect(layerCanvas.width).toBe(100)

    scene.dispose()
    expect(location.live).toBe(0)
    expect(mounted.count).toBe(0)
    expect(layer.disposed).toBe(true)
    expect(surface.disposed).toBe(true)
    expect(layerCanvas.width).toBe(0)
    expect(surface.context.canvas.width).toBe(0)
  })

  it("removing a layer disposes it; disposing a layer removes it from its surface", () => {
    const location = new CountingVar(Point.zero)
    const surface = new Surface({ scheduler })
    const first = surface.createLayer()
    const second = surface.createLayer()
    first.add(new View({ location }))
    second.add(new View({ location }))
    expect(location.live).toBe(2)
    surface.removeLayer(first)
    expect(first.disposed).toBe(true)
    expect(location.live).toBe(1)
    second.dispose()
    expect(surface.layers).toHaveLength(0)
    expect(location.live).toBe(0)
    expect(() => second.add(new View())).toThrow(/disposed/)
    surface.dispose()
  })

  it("disposing a surface by itself disposes its layers", () => {
    const location = new CountingVar(Point.zero)
    const surface = new Surface({ scheduler })
    surface.createLayer().add(new View({ location }))
    surface.dispose()
    expect(location.live).toBe(0)
  })

  it("removes every DOM listener a scene and its controllers attached, even a dropped zoom-pan disposable", () => {
    const listeners = trackListeners()
    const canvas = document.createElement("canvas")
    const scene = new Scene(canvas.getContext("2d")!, { scheduler })
    build(scene, new CountingVar(Point.zero), { count: 0 })
    expect(listeners.live()).toBeGreaterThan(0)
    scene.dispose()
    expect(listeners.live()).toBe(0)
  })

  it("leaks nothing when SceneCanvas mounts and unmounts under StrictMode", () => {
    const location = new CountingVar(Point.zero)
    const mounted = { count: 0 }
    const listeners = trackListeners()
    const host = document.createElement("div")
    document.body.appendChild(host)
    const root = createRoot(host)
    const scenes: Scene[] = []
    act(() => {
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(SceneCanvas, {
            options: { scheduler },
            setup: scene => {
              scenes.push(scene)
              build(scene, location, mounted)
            },
          }),
        ),
      )
    })
    // StrictMode mounts, unmounts and mounts again: one scene is left alive.
    expect(scenes.length).toBe(2)
    expect(location.live).toBe(2)
    expect(mounted.count).toBe(1)
    act(() => root.unmount())
    expect(location.live).toBe(0)
    expect(mounted.count).toBe(0)
    expect(listeners.live()).toBe(0)
  })

  it("useScene disposes the scene when setup throws", () => {
    const listeners = trackListeners()
    const host = document.createElement("div")
    document.body.appendChild(host)
    const root = createRoot(host)
    let created: Scene | null = null
    function Broken() {
      const ref = { current: null as HTMLCanvasElement | null }
      useScene(
        ref,
        scene => {
          created = scene
          throw new Error("setup failed")
        },
        [],
        { scheduler },
      )
      return createElement("canvas", { ref: (element: HTMLCanvasElement | null) => (ref.current = element) })
    }
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(() =>
      act(() => {
        root.render(createElement(Broken))
      }),
    ).toThrow(/setup failed/)
    errors.mockRestore()
    expect(created).not.toBeNull()
    expect(listeners.live()).toBe(0)
  })
})
