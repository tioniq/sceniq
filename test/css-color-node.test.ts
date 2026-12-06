import { describe, expect, it } from "vitest"
import { Color } from "../src/color/color"
import { createCssColorVar, readCssColor, resolveCssColor } from "../src/color/css-color"

describe("CSS colours without a DOM", () => {
  it("still reads hex and rgb() values, and gives the fallback for the rest", () => {
    expect(resolveCssColor("#0f08")).toEqual(new Color(0, 255, 0, 136))
    expect(readCssColor("rgb(4, 5, 6)")).toBe("rgba(4, 5, 6, 1)")
    expect(resolveCssColor("--accent")).toBeNull()
    expect(resolveCssColor("oklch(0.5 0.1 200)")).toBeNull()
    expect(readCssColor("var(--accent)", { fallback: Color.white })).toBe("rgba(255, 255, 255, 1)")
  })

  it("a theme variable holds what it reads, and subscribing needs no DOM", () => {
    const accent = createCssColorVar("#123456")
    const seen: string[] = []
    const subscription = accent.subscribe(value => seen.push(value))
    expect(seen).toEqual(["rgba(18, 52, 86, 1)"])
    subscription.dispose()
  })
})
