// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest"
import { Color } from "../src/color/color"
import { createCssColorVar, createThemeVar, readCssColor, resolveCssColor } from "../src/color/css-color"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  document.documentElement.removeAttribute("style")
  document.documentElement.className = ""
  document.body.innerHTML = ""
})

describe("resolveCssColor", () => {
  it("reads hex and rgb() values exactly, alpha included", () => {
    expect(resolveCssColor("#ff000080")).toEqual(new Color(255, 0, 0, 128))
    expect(resolveCssColor("rgb(1 2 3 / 50%)")).toEqual(new Color(1, 2, 3, 128))
    expect(resolveCssColor("rgba(10, 20, 30, 0.25)")).toEqual(new Color(10, 20, 30, 64))
    expect(readCssColor("#336699")).toBe("rgba(51, 102, 153, 1)")
  })

  it("reads a custom property by name, and var() through the computed style", () => {
    document.documentElement.style.setProperty("--ink", "#102030")
    expect(readCssColor("--ink")).toBe("rgba(16, 32, 48, 1)")
    expect(readCssColor("var(--ink)")).toBe("rgba(16, 32, 48, 1)")
  })

  it("reads custom properties in the styles of the element given", () => {
    document.documentElement.style.setProperty("--ink", "#000000")
    const panel = document.createElement("div")
    panel.style.setProperty("--ink", "#ffffff")
    document.body.appendChild(panel)
    expect(readCssColor("--ink", { element: panel })).toBe("rgba(255, 255, 255, 1)")
  })

  it("gives the fallback for what it cannot read", () => {
    expect(resolveCssColor("--missing")).toBeNull()
    expect(resolveCssColor("not-a-colour")).toBeNull()
    expect(readCssColor("--missing", { fallback: new Color(1, 2, 3) })).toBe("rgba(1, 2, 3, 1)")
    expect(readCssColor("--missing")).toBe("rgba(0, 0, 0, 1)")
  })

  it("paints what it cannot parse (oklch, color-mix) into a canvas and reads the pixel back", async () => {
    let fillStyle = "#000000"
    const context = {
      get fillStyle() {
        return fillStyle
      },
      set fillStyle(value: string) {
        // A canvas keeps its old style for a value it does not understand.
        if (value.startsWith("oklch") || value.startsWith("#")) fillStyle = value
      },
      clearRect() {},
      fillRect() {},
      getImageData: () => ({ data: fillStyle.startsWith("oklch") ? [12, 34, 56, 128] : [0, 0, 0, 255] }),
    }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never)
    // A fresh module, so that its canvas is made with the mock.
    const fresh = await import("../src/color/css-color")
    expect(fresh.resolveCssColor("oklch(0.5 0.1 200)")).toEqual(new Color(12, 34, 56, 128))
    expect(fresh.resolveCssColor("bogus(1)")).toBeNull()
  })
})

describe("createThemeVar", () => {
  it("reads again when the root element's class changes, only while subscribed", async () => {
    let reads = 0
    const theme = createThemeVar(() => {
      reads++
      return document.documentElement.classList.contains("dark") ? "dark" : "light"
    })
    const seen: string[] = []
    const subscription = theme.subscribe(value => seen.push(value))
    document.documentElement.classList.add("dark")
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(seen).toEqual(["light", "dark"])
    subscription.dispose()
    const before = reads
    document.documentElement.classList.remove("dark")
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(reads).toBe(before)
    // Unwatched, a read reads afresh.
    expect(theme.value).toBe("light")
  })

  it("unwatched, builds nothing new while the theme stays, and keeps an equal value", () => {
    let reads = 0
    const theme = createThemeVar(
      () => {
        reads++
        return { dark: document.documentElement.classList.contains("dark") }
      },
      { equals: (a, b) => a.dark === b.dark },
    )
    const first = theme.value
    expect(theme.value).toBe(first)
    expect(theme.value).toBe(first)
    expect(reads).toBe(1)
    document.documentElement.classList.add("dark")
    const dark = theme.value
    expect(dark).toEqual({ dark: true })
    expect(reads).toBe(2)
    // A class change that leaves the theme as it was gives the same object back.
    document.documentElement.classList.add("compact")
    expect(theme.value).toBe(dark)
    expect(reads).toBe(3)
  })

  it("reads again when the system colour scheme changes", () => {
    const listeners: (() => void)[] = []
    let dark = false
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("dark") && dark,
      addEventListener: (_: string, listener: () => void) => listeners.push(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.splice(listeners.indexOf(listener), 1),
    }))
    const scheme = createThemeVar(() => (globalThis.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"))
    const seen: string[] = []
    const subscription = scheme.subscribe(value => seen.push(value))
    expect(listeners).toHaveLength(1)
    dark = true
    for (const listener of listeners.slice()) listener()
    expect(seen).toEqual(["light", "dark"])
    subscription.dispose()
    expect(listeners).toHaveLength(0)
  })

  it("follows a custom property as an rgba() string", async () => {
    document.documentElement.style.setProperty("--accent", "#ff0000")
    const accent = createCssColorVar("--accent")
    const seen: string[] = []
    const subscription = accent.subscribe(value => seen.push(value))
    document.documentElement.style.setProperty("--accent", "#0000ff")
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(seen).toEqual(["rgba(255, 0, 0, 1)", "rgba(0, 0, 255, 1)"])
    subscription.dispose()
  })
})
