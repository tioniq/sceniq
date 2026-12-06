// @vitest-environment happy-dom
import { act, createElement, createRef } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { SceneCanvas } from "../src/react"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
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
    translate: noop,
    clearRect: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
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

function mount() {
  const host = document.createElement("div")
  document.body.appendChild(host)
  return createRoot(host)
}

describe("SceneCanvas", () => {
  it("creates a scene on its canvas, and disposes it and the setup's result on unmount", () => {
    const root = mount()
    const scenes: Scene[] = []
    const cleanup = vi.fn()
    const sceneRef = createRef<Scene | null>()
    const canvasRef = createRef<HTMLCanvasElement | null>()
    act(() => {
      root.render(
        createElement(SceneCanvas, {
          className: "chart",
          options: { scheduler },
          sceneRef,
          canvasRef,
          setup: scene => {
            scenes.push(scene)
            scene.createSurface()
            return cleanup
          },
        }),
      )
    })
    const canvas = document.querySelector("canvas")!
    expect(canvas.className).toBe("chart")
    expect(canvas.tabIndex).toBe(0)
    expect(canvas.style.width).toBe("100%")
    expect(scenes).toHaveLength(1)
    expect(scenes[0].container).toBe(canvas)
    expect(sceneRef.current).toBe(scenes[0])
    expect(canvasRef.current).toBe(canvas)
    const dispose = vi.spyOn(scenes[0], "dispose")
    act(() => root.unmount())
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(sceneRef.current).toBeNull()
  })

  it("sets up again on a new scene only when deps change", () => {
    const root = mount()
    const scenes: Scene[] = []
    const disposed: { dispose(): void }[] = []
    const render = (key: number, label: string) =>
      root.render(
        createElement(SceneCanvas, {
          deps: [key],
          options: { scheduler },
          style: { height: 200 },
          "aria-label": label,
          setup: scene => {
            scenes.push(scene)
            const handle = { dispose: vi.fn() }
            disposed.push(handle)
            return handle
          },
        }),
      )
    act(() => render(1, "a"))
    act(() => render(1, "b"))
    expect(scenes).toHaveLength(1)
    expect(document.querySelector("canvas")!.getAttribute("aria-label")).toBe("b")
    expect(document.querySelector("canvas")!.style.height).toBe("200px")
    act(() => render(2, "b"))
    expect(scenes).toHaveLength(2)
    expect(scenes[1]).not.toBe(scenes[0])
    expect(disposed[0].dispose).toHaveBeenCalledTimes(1)
    expect(disposed[1].dispose).not.toHaveBeenCalled()
    act(() => root.unmount())
    expect(disposed[1].dispose).toHaveBeenCalledTimes(1)
  })
})
