import { createFuncVar, type EqualityComparer, type Var } from "@tioniq/eventiq"
import { Color } from "./color"

export interface CssColorOptions {
  /**
   * The element whose styles the colour is read in: custom properties and `currentColor` resolve as
   * they do there. Default the document's root element.
   */
  readonly element?: Element
  /** What to give when the colour cannot be read (no DOM, an unknown name). Default opaque black. */
  readonly fallback?: Color
}

let probeContext: CanvasRenderingContext2D | null | undefined

/** A 1×1 canvas to paint a colour into and read it back; null where there is none (plain Node). */
function probe(): CanvasRenderingContext2D | null {
  if (probeContext === undefined) {
    probeContext = null
    try {
      const canvas = globalThis.document?.createElement("canvas")
      canvas.width = 1
      canvas.height = 1
      probeContext = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | null
    } catch {
      probeContext = null
    }
  }
  return probeContext
}

const RGB = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i
const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i

/** An `rgb()`/`rgba()` with plain numbers, or a hex colour, read exactly; null for anything else. */
function parseSimple(text: string): Color | null {
  if (HEX.test(text)) {
    return Color.parse(text)
  }
  const match = RGB.exec(text)
  if (!match) {
    return null
  }
  const alpha = match[4] === undefined ? 1 : match[5] === "%" ? Number(match[4]) / 100 : Number(match[4])
  const channel = (value: string) => Math.max(0, Math.min(255, Math.round(Number(value))))
  return new Color(channel(match[1]), channel(match[2]), channel(match[3]), Math.round(Math.max(0, Math.min(1, alpha)) * 255))
}

/** The computed `color` of a hidden element given `value`, in the styles of `parent`. */
function computeColor(value: string, parent: Element): string | null {
  const document = parent.ownerDocument
  const view = document?.defaultView
  if (!document || typeof view?.getComputedStyle !== "function") {
    return null
  }
  const element = document.createElement("span")
  element.style.display = "none"
  element.style.color = value
  if (!element.style.color) {
    // Not a colour the browser accepts.
    return null
  }
  parent.appendChild(element)
  try {
    return view.getComputedStyle(element).color || null
  } finally {
    element.remove()
  }
}

/** Paints a colour the canvas understands and reads the pixel back. */
function paintColor(value: string): Color | null {
  const context = probe()
  if (!context) {
    return null
  }
  try {
    // An unknown colour leaves fillStyle as it was: two different starts tell one apart.
    context.fillStyle = "#000"
    context.fillStyle = value
    const first = context.fillStyle
    context.fillStyle = "#fff"
    context.fillStyle = value
    if (context.fillStyle !== first) {
      return null
    }
    context.clearRect(0, 0, 1, 1)
    context.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
    return new Color(r, g, b, a)
  } catch {
    return null
  }
}

/**
 * Reads any CSS colour as a {@link Color} (channels 0 to 255): a name or hex value, `rgb()`, `hsl()`,
 * `oklch()`, `color-mix()`, `light-dark()`, `var(--accent)`, `currentColor`, or a custom property's
 * name (`"--accent"`) alone. Custom properties resolve in `options.element`'s styles.
 *
 * The browser computes the colour; plain `rgb()` and hex results are read exactly, anything else
 * (`oklch`, `color(srgb …)`) is painted into a one-pixel canvas and read back, which rounds a
 * translucent colour's channels a little. Returns null where it cannot be read: an unknown value, or
 * no DOM (plain Node, where a hex or `rgb()` value is still read).
 */
export function resolveCssColor(color: string, options?: CssColorOptions): Color | null {
  let value = color.trim()
  const element = options?.element ?? globalThis.document?.documentElement
  if (value.startsWith("--")) {
    if (!element || typeof element.ownerDocument?.defaultView?.getComputedStyle !== "function") {
      return null
    }
    value = element.ownerDocument.defaultView.getComputedStyle(element).getPropertyValue(value).trim()
    if (!value) {
      return null
    }
  }
  const simple = parseSimple(value)
  if (simple) {
    return simple
  }
  const computed = element ? computeColor(value, element) : null
  if (computed) {
    return parseSimple(computed) ?? paintColor(computed)
  }
  return paintColor(value)
}

/**
 * Any CSS colour (see {@link resolveCssColor}) as an `rgba(r, g, b, a)` string a canvas takes, or
 * `options.fallback` (default opaque black) when it cannot be read.
 */
export function readCssColor(color: string, options?: CssColorOptions): string {
  return (resolveCssColor(color, options) ?? options?.fallback ?? Color.black).toRgbaString()
}

export interface ThemeVarOptions<T> {
  /** The element whose attributes are watched. Default the document's root element (`<html>`). */
  readonly element?: Element
  /** The attributes whose change means a new theme. Default `class`, `style`, `data-theme` and `data-color-scheme`. */
  readonly attributes?: readonly string[]
  /** Media queries whose change means a new theme. Default `(prefers-color-scheme: dark)`. */
  readonly media?: readonly string[]
  /** When the value read again counts as unchanged. Default `===`; pass one for objects. */
  readonly equals?: EqualityComparer<T>
}

/**
 * A variable holding `read()`, read again whenever the theme may have changed: the system's colour
 * scheme (`prefers-color-scheme`) or the root element's `class`, `style` or `data-theme`, as a dark
 * mode switch sets them. It watches only while something is subscribed (a view bound to it, a
 * `subscribe`, `startPersistent()`), so it needs no disposing, and while watched every read is the
 * value held. Unwatched, a read checks the watched attributes and media queries and returns the last
 * value while they are as they were, so reading it in a draw loop builds nothing new; a change made
 * some other way (a stylesheet swapped) is seen only while watched, so keep it subscribed, or call
 * `startPersistent()`, for as long as it is used. Without a DOM it simply holds `read()`.
 *
 * ```ts
 * const palette = createThemeVar(() => ({ ink: readCssColor("--ink"), rule: readCssColor("--rule") }), {
 *   equals: (a, b) => a.ink === b.ink && a.rule === b.rule,
 * })
 * ```
 */
export function createThemeVar<T>(read: () => T, options?: ThemeVarOptions<T>): Var<T> {
  const equals = options?.equals ?? ((a: T, b: T) => a === b)
  const attributes = options?.attributes ?? ["class", "style", "data-theme", "data-color-scheme"]
  const queries = options?.media ?? ["(prefers-color-scheme: dark)"]
  const target = () => options?.element ?? globalThis.document?.documentElement
  /** What the theme depends on, cheap to read: the watched attributes and media queries. */
  const signature = (): string => {
    const element = target()
    let key = ""
    if (element) {
      for (const name of attributes) key += `${name}=${element.getAttribute(name) ?? ""};`
    }
    const matchMedia = globalThis.matchMedia
    if (typeof matchMedia === "function") {
      for (const query of queries) {
        try {
          key += matchMedia(query).matches ? "1" : "0"
        } catch {
          key += "-"
        }
      }
    }
    return key
  }
  // The last value read and the theme it was read in, so an unwatched read builds nothing new while
  // the theme stays the same, and a value read again that equals the last keeps the last.
  let cached: { value: T; signature: string } | null = null
  const readCached = (force: boolean): T => {
    const key = signature()
    if (!force && cached && cached.signature === key) {
      return cached.value
    }
    const value = read()
    if (cached && equals(cached.value, value)) {
      cached = { value: cached.value, signature: key }
      return cached.value
    }
    cached = { value, signature: key }
    return value
  }
  return createFuncVar<T>(
    variable => {
      const update = () => {
        // A watched change reads again even when the attributes look the same (a stylesheet swapped by a script).
        variable.value = readCached(true)
      }
      update()
      const cleanups: (() => void)[] = []
      const element = target()
      const Observer = globalThis.MutationObserver
      if (element && typeof Observer === "function") {
        const observer = new Observer(update)
        observer.observe(element, { attributes: true, attributeFilter: [...attributes] })
        cleanups.push(() => observer.disconnect())
      }
      const matchMedia = globalThis.matchMedia
      if (typeof matchMedia === "function") {
        for (const query of queries) {
          try {
            const list = matchMedia(query)
            if (typeof list?.addEventListener === "function") {
              list.addEventListener("change", update)
              cleanups.push(() => list.removeEventListener("change", update))
            }
          } catch {
            // A query the browser does not understand is not watched.
          }
        }
      }
      return {
        dispose: () => {
          for (const cleanup of cleanups) cleanup()
        },
      }
    },
    () => readCached(false),
    equals,
  )
}

/**
 * A CSS colour (see {@link readCssColor}) as a variable of `rgba()` strings that follows the theme (see
 * {@link createThemeVar}): `createCssColorVar("--accent")`.
 */
export function createCssColorVar(color: string, options?: CssColorOptions & Omit<ThemeVarOptions<string>, "equals">): Var<string> {
  return createThemeVar(() => readCssColor(color, options), options)
}
