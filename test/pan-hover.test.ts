// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Point } from "../src/geo/point"
import { Size } from "../src/geo/size"
import { Scene } from "../src/scene"
import { FrameScheduler } from "../src/update/scheduler"
import { View } from "../src/view"
import { attachZoomPan, type ZoomPanOptions } from "../src/zoom-pan"

function fakeContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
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
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D
}

function pointer(type: string, x: number, y: number) {
  return new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, button: 0, buttons: 1, isPrimary: true, pointerType: "mouse" })
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ""
})

/** A row of 10 x 10 boxes 15 units apart, and every change of which one is hovered. */
function setup(zoomPan?: ZoomPanOptions | false) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return fakeContext(this)
  } as never)
  const element = document.createElement("canvas")
  Object.defineProperty(element, "offsetWidth", { value: 400 })
  Object.defineProperty(element, "offsetHeight", { value: 300 })
  element.setPointerCapture = () => {}
  element.releasePointerCapture = () => {}
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 400, height: 300 } as DOMRect)
  document.body.appendChild(element)
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const scene = new Scene(element.getContext("2d")!, { scheduler })
  const surface = scene.createSurface()
  const layer = surface.createLayer(0)
  const hovers: number[] = []
  const clicks: number[] = []
  const boxes: View[] = []
  for (let i = 0; i < 20; i++) {
    const box = new View({ size: new Size(10, 10), location: new Point(i * 15, 0) })
    box.hovered.subscribeSilent(hovered => {
      if (hovered) hovers.push(i)
    })
    box.onClick.subscribe(() => clicks.push(i))
    boxes.push(box)
    layer.add(box)
  }
  const flush = () => {
    while (frames.length > 0) frames.shift()!()
  }
  flush()
  if (zoomPan !== false) attachZoomPan(scene, surface, zoomPan)
  const send = (type: string, x: number, y: number) => {
    element.dispatchEvent(pointer(type, x, y))
    flush()
  }
  const hovered = () => boxes.flatMap((box, i) => (box.hovered.value ? [i] : []))
  return { scene, surface, boxes, hovers, clicks, send, hovered }
}

describe("hover under a panning drag", () => {
  it("stays on the item pressed while the drag pans, and follows the pointer again after the release", () => {
    const { scene, surface, boxes, hovers, clicks, send, hovered } = setup()
    send("pointermove", 5, 5)
    send("pointerdown", 5, 5)
    expect(boxes[0].pressed.value).toBe(true)
    hovers.length = 0
    for (let x = 20; x <= 95; x += 15) send("pointermove", x, 5)
    // The camera followed the drag, and nothing else lit up on the way.
    expect(surface.camera.matrix.e).toBe(90)
    expect(hovers).toEqual([])
    expect(hovered()).toEqual([0])
    // The press went past the click slop: it is the pan's now.
    expect(boxes[0].pressed.value).toBe(false)
    send("pointerup", 95, 5)
    expect(clicks).toEqual([])
    // The content moved with the pointer: it is over the same box.
    expect(hovered()).toEqual([0])
    // Hover follows plain moves again.
    send("pointermove", 115, 5)
    expect(hovered()).toEqual([1])
    scene.dispose()
  })

  it("a press that does not move still clicks", () => {
    const { scene, clicks, send } = setup()
    send("pointermove", 20, 5)
    send("pointerdown", 20, 5)
    send("pointerup", 20, 5)
    expect(clicks).toEqual([1])
    scene.dispose()
  })

  it("holdHover: false leaves views to every move", () => {
    const { scene, hovers, send } = setup({ holdHover: false })
    send("pointermove", 5, 5)
    send("pointerdown", 5, 5)
    hovers.length = 0
    for (let x = 20; x <= 95; x += 15) send("pointermove", x, 5)
    expect(hovers.length).toBeGreaterThan(0)
    scene.dispose()
  })
})

describe("Scene.holdHover", () => {
  it("holds views' hover until released, then takes it from the pointer's last position", () => {
    const { scene, send, hovered } = setup(false)
    send("pointermove", 5, 5)
    const hold = scene.holdHover()
    const second = scene.holdHover()
    send("pointermove", 50, 5)
    expect(hovered()).toEqual([0])
    hold.dispose()
    hold.dispose()
    expect(hovered()).toEqual([0])
    second.dispose()
    expect(hovered()).toEqual([3])
    scene.dispose()
  })
})
