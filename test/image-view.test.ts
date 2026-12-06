// @vitest-environment happy-dom
import { createVar } from "@tioniq/eventiq"
import { describe, expect, it, vi } from "vitest"
import { ImageView } from "../src/drawables/image"
import { Size } from "../src/geo/size"

function loadingImage(): HTMLImageElement {
  const image = document.createElement("img")
  let loaded = false
  Object.defineProperty(image, "complete", { get: () => loaded })
  Object.defineProperty(image, "naturalWidth", { get: () => (loaded ? 40 : 0) })
  Object.defineProperty(image, "naturalHeight", { get: () => (loaded ? 20 : 0) })
  ;(image as unknown as { finish(): void }).finish = () => {
    loaded = true
    image.dispatchEvent(new Event("load"))
  }
  return image
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const element = document.createElement("canvas")
  element.width = width
  element.height = height
  return element
}

describe("ImageView sources", () => {
  it("shows an image element that is still loading once it has loaded", () => {
    const image = loadingImage()
    const view = new ImageView({ image })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    expect(view.loadedImage.value).toBeNull()
    ;(image as unknown as { finish(): void }).finish()
    expect(view.loadedImage.value).toBe(image)
    expect(view.imageSize).toEqual(new Size(40, 20))
    expect(changed).toHaveBeenCalled()
  })

  it("draws a canvas", () => {
    const source = canvas(30, 10)
    const view = new ImageView({ image: source })
    view.onChanged.subscribe(() => {})
    expect(view.loadedImage.value).toBe(source)
    expect(view.imageSize).toEqual(new Size(30, 10))
  })

  it("keeps an image set while detached, and after it is shown again", () => {
    const view = new ImageView()
    const source = canvas(8, 8)
    view.image = source
    const subscription = view.onChanged.subscribe(() => {})
    expect(view.loadedImage.value).toBe(source)
    subscription.dispose()
    view.onChanged.subscribe(() => {})
    expect(view.loadedImage.value).toBe(source)
    expect(view.image.value).toBe(source)
  })

  it("takes a radius set while the radius is bound to a variable", () => {
    const radius = createVar(4)
    const view = new ImageView({ radius })
    view.onChanged.subscribe(() => {})
    view.radius = 9
    expect(view.radius.value.topLeft).toBe(9)
    radius.value = 2
    expect(view.radius.value.topLeft).toBe(2)
  })
})
