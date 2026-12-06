import { type Var, Vary } from "@tioniq/eventiq"
import { Size } from "./geo/size"
import { addEventListener, Disposable } from "@tioniq/disposiq"

export interface MeasurerOptions {
  enableResizeObserver?: boolean
}

/**
 * Follows the size of a canvas's content box: the area its bitmap is shown in, inside any border
 * and padding. With a ResizeObserver it also reports the exact size in device pixels where the
 * browser knows it (`devicePixelContentBoxSize`), so the bitmap matches the screen's pixels.
 */
export class Measurer extends Disposable {
  private readonly _size: Vary<Size>
  private readonly _deviceSize = new Vary<Size | null>(null, (a, b) => (a && b ? a.equals(b) : a === b))

  constructor(
    private readonly _canvas: HTMLCanvasElement,
    options?: MeasurerOptions
  ) {
    super()
    this._size = new Vary<Size>(contentBoxSize(_canvas), (s1, s2) => s1.equals(s2))

    if (options?.enableResizeObserver && typeof globalThis.ResizeObserver === "function") {
      const resizeObserver = new ResizeObserver(entries => {
        const entry = entries[entries.length - 1]
        const box = entry?.contentBoxSize?.[0]
        // Inline and block sizes are width and height in horizontal writing modes, which a canvas has.
        this._size.value = box ? new Size(box.inlineSize, box.blockSize) : contentBoxSize(this._canvas)
        const device = entry?.devicePixelContentBoxSize?.[0]
        this._deviceSize.value = device ? new Size(device.inlineSize, device.blockSize) : null
      })
      try {
        resizeObserver.observe(_canvas, { box: "device-pixel-content-box" })
      } catch {
        // Browsers without device-pixel boxes reject the option.
        resizeObserver.observe(_canvas)
      }
      this.addDisposable(() => resizeObserver.disconnect())
    } else {
      const resizeCanvas = () => {
        this._size.value = contentBoxSize(this._canvas)
      }
      this.addDisposable(addEventListener(globalThis as unknown as Window, "resize", resizeCanvas))
    }
  }

  /** The content box in CSS pixels, possibly fractional. */
  get size(): Var<Size> {
    return this._size
  }

  /** The content box in device pixels as the browser lays it out; null where it does not say. */
  get deviceSize(): Var<Size | null> {
    return this._deviceSize
  }
}

/** The content box of an element in CSS pixels: its layout size without border and padding. */
function contentBoxSize(element: HTMLElement): Size {
  const style = typeof globalThis.getComputedStyle === "function" ? globalThis.getComputedStyle(element) : null
  const px = (value: string | undefined) => {
    const number = value ? Number.parseFloat(value) : 0
    return Number.isFinite(number) ? number : 0
  }
  const horizontal = style
    ? px(style.borderLeftWidth) + px(style.borderRightWidth) + px(style.paddingLeft) + px(style.paddingRight)
    : 0
  const vertical = style
    ? px(style.borderTopWidth) + px(style.borderBottomWidth) + px(style.paddingTop) + px(style.paddingBottom)
    : 0
  return new Size(Math.max(0, element.offsetWidth - horizontal), Math.max(0, element.offsetHeight - vertical))
}
