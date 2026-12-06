// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Camera } from "../src/camera"
import { Point } from "../src/geo/point"
import { KeyboardObserver } from "../src/input/keyboard-observer"
import { PointerObserver } from "../src/input/pointer-observer"
import type { Scene } from "../src/scene"
import type { Surface } from "../src/surface"
import { attachZoomPan } from "../src/zoom-pan"

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

function element(): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.tabIndex = 0
  document.body.appendChild(canvas)
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0, toJSON() {} } as DOMRect)
  return canvas
}

function pointer(type: string, init: { id?: number; x: number; y: number; button?: number; primary?: boolean; kind?: string }) {
  return new PointerEvent(type, {
    pointerId: init.id ?? 1,
    clientX: init.x,
    clientY: init.y,
    button: init.button ?? 0,
    isPrimary: init.primary ?? true,
    pointerType: init.kind ?? "mouse",
    bubbles: true,
    cancelable: true,
  })
}

/** A scene and surface reduced to what the zoom-pan controls use. */
function controls(options?: Parameters<typeof attachZoomPan>[2]) {
  const canvas = element()
  const pointerObserver = new PointerObserver(canvas)
  const keyboardObserver = new KeyboardObserver(canvas)
  const context = { canvas: { width: 400, height: 300 }, getTransform: () => new DOMMatrix() }
  const camera = new Camera(context as unknown as CanvasRenderingContext2D)
  const scene = { pointerObserver, keyboardObserver } as unknown as Scene
  const surface = { camera } as unknown as Surface
  const subscription = attachZoomPan(scene, surface, options)
  return { canvas, camera, subscription, pointerObserver }
}

describe("KeyboardObserver", () => {
  it("leaves keys nobody handles to the browser, Tab included", () => {
    const canvas = element()
    const observer = new KeyboardObserver(canvas)
    observer.onKeyDown.subscribe(e => {
      if (e.key === "Delete") {
        e.preventDefault()
      }
    })
    const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true })
    canvas.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(false)
    const del = new KeyboardEvent("keydown", { key: "Delete", cancelable: true })
    canvas.dispatchEvent(del)
    expect(del.defaultPrevented).toBe(true)
  })
})

describe("PointerObserver", () => {
  it("captures the pointer on down, so a drag continues outside the element", () => {
    const canvas = element()
    const capture = vi.fn()
    canvas.setPointerCapture = capture
    const observer = new PointerObserver(canvas)
    observer.onPointerDown.subscribe(() => {})
    canvas.dispatchEvent(pointer("pointerdown", { id: 7, x: 10, y: 10 }))
    expect(capture).toHaveBeenCalledWith(7)
    expect(observer.activePointers.has(7)).toBe(true)
    canvas.dispatchEvent(pointer("pointerup", { id: 7, x: 500, y: 500 }))
    expect(observer.activePointers.size).toBe(0)
  })

  it("reports movement per pointer, touch included", () => {
    const canvas = element()
    canvas.setPointerCapture = () => {}
    const observer = new PointerObserver(canvas)
    const moves: { id: number; dx: number; dy: number }[] = []
    observer.onPointerMove.subscribe(e => moves.push({ id: e.pointerId, dx: e.movement.x, dy: e.movement.y }))
    canvas.dispatchEvent(pointer("pointerdown", { id: 1, x: 10, y: 10, kind: "touch" }))
    canvas.dispatchEvent(pointer("pointerdown", { id: 2, x: 100, y: 100, kind: "touch", primary: false }))
    canvas.dispatchEvent(pointer("pointermove", { id: 1, x: 15, y: 12, kind: "touch" }))
    canvas.dispatchEvent(pointer("pointermove", { id: 2, x: 90, y: 100, kind: "touch", primary: false }))
    expect(moves).toEqual([
      { id: 1, dx: 5, dy: 2 },
      { id: 2, dx: -10, dy: 0 },
    ])
  })

  it("does not prevent the wheel unless a handler does", () => {
    const canvas = element()
    const observer = new PointerObserver(canvas)
    observer.onWheel.subscribe(() => {})
    const wheel = new WheelEvent("wheel", { deltaY: 100, cancelable: true })
    canvas.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(false)
  })
})

describe("attachZoomPan", () => {
  it("pans with a drag that continues past the element's edge", () => {
    const { canvas, camera } = controls()
    canvas.setPointerCapture = () => {}
    canvas.dispatchEvent(pointer("pointerdown", { x: 390, y: 150 }))
    canvas.dispatchEvent(pointer("pointermove", { x: 450, y: 170 }))
    canvas.dispatchEvent(pointer("pointerleave", { x: 450, y: 170 }))
    canvas.dispatchEvent(pointer("pointermove", { x: 480, y: 180 }))
    expect(camera.matrix.e).toBeCloseTo(90)
    expect(camera.matrix.f).toBeCloseTo(30)
    canvas.dispatchEvent(pointer("pointerup", { x: 480, y: 180 }))
    canvas.dispatchEvent(pointer("pointermove", { x: 500, y: 180 }))
    expect(camera.matrix.e).toBeCloseTo(90)
  })

  it("pinch-zooms about the fingers' midpoint", () => {
    const { canvas, camera } = controls()
    canvas.setPointerCapture = () => {}
    canvas.dispatchEvent(pointer("pointerdown", { id: 1, x: 180, y: 150, kind: "touch" }))
    canvas.dispatchEvent(pointer("pointerdown", { id: 2, x: 220, y: 150, kind: "touch", primary: false }))
    canvas.dispatchEvent(pointer("pointermove", { id: 1, x: 160, y: 150, kind: "touch" }))
    canvas.dispatchEvent(pointer("pointermove", { id: 2, x: 240, y: 150, kind: "touch", primary: false }))
    expect(camera.currentZoom.value).toBeCloseTo(2)
    // The midpoint (200, 150) stays on the same world point.
    const world = camera.deviceToWorld(new Point(200, 150))
    expect(world.x).toBeCloseTo(200)
    expect(world.y).toBeCloseTo(150)
  })

  it("respects pinch: false and the zoom limits", () => {
    const { canvas, camera } = controls({ pinch: false, maxZoom: 1.5 })
    canvas.setPointerCapture = () => {}
    canvas.dispatchEvent(pointer("pointerdown", { id: 1, x: 180, y: 150, kind: "touch" }))
    canvas.dispatchEvent(pointer("pointerdown", { id: 2, x: 220, y: 150, kind: "touch", primary: false }))
    canvas.dispatchEvent(pointer("pointermove", { id: 2, x: 260, y: 150, kind: "touch", primary: false }))
    expect(camera.currentZoom.value).toBe(1)
    camera.zoom(4)
    expect(camera.currentZoom.value).toBeCloseTo(1.5)
  })

  it("zooms with the wheel in zoom mode and marks the wheel handled", () => {
    const { canvas, camera } = controls({ wheel: "zoom" })
    const wheel = new WheelEvent("wheel", { deltaY: -100, clientX: 100, clientY: 100, cancelable: true })
    // happy-dom's WheelEvent drops clientX/clientY.
    Object.defineProperty(wheel, "clientX", { value: 100 })
    Object.defineProperty(wheel, "clientY", { value: 100 })
    canvas.dispatchEvent(wheel)
    expect(camera.currentZoom.value).toBeGreaterThan(1)
    expect(wheel.defaultPrevented).toBe(true)
  })

  it("pans with the plain wheel by default and leaves a wheel it does not handle alone", () => {
    const { canvas, camera } = controls({ ctrlWheel: "none" })
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, cancelable: true }))
    expect(camera.matrix.f).toBeCloseTo(-40)
    const ctrl = new WheelEvent("wheel", { deltaY: 40, ctrlKey: true, cancelable: true })
    // happy-dom's WheelEvent ignores the modifier keys of its init.
    Object.defineProperty(ctrl, "ctrlKey", { value: true })
    canvas.dispatchEvent(ctrl)
    expect(ctrl.defaultPrevented).toBe(false)
    expect(camera.currentZoom.value).toBe(1)
  })

  it("zooms with + and - and prevents only those keys", () => {
    const { canvas, camera } = controls()
    const plus = new KeyboardEvent("keydown", { key: "+", cancelable: true })
    canvas.dispatchEvent(plus)
    expect(camera.currentZoom.value).toBeCloseTo(2)
    expect(plus.defaultPrevented).toBe(true)
    const tab = new KeyboardEvent("keydown", { key: "Tab", cancelable: true })
    canvas.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(false)
  })
})
