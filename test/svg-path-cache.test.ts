import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { drawItem } from "../src/svg/svg-draw"
import type { DrawContext } from "../src/svg/svg-draw-context"
import type { SvgItem } from "../src/svg/svg-types"

let built: string[] = []

beforeEach(() => {
  built = []
  vi.stubGlobal(
    "Path2D",
    class {
      constructor(d?: string) {
        built.push(d ?? "")
      }
      moveTo() {}
      lineTo() {}
      closePath() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const dc: DrawContext = {
  masks: new Map(),
  clipPaths: new Map(),
  defs: new Map(),
  globalFill: "#000",
  customFill: null,
  defaultLineWidth: 1,
  defaultLineCap: "butt",
  defaultLineJoin: "miter",
}

const ctx = { globalAlpha: 1, fill() {}, stroke() {}, setLineDash() {} } as unknown as CanvasRenderingContext2D

describe("SVG path cache", () => {
  it("parses a path once, and again only when its d changes", () => {
    const item = { type: "path", d: "M0 0 L10 10" } as SvgItem & { d: string }
    drawItem(ctx, item, dc)
    drawItem(ctx, item, dc)
    expect(built).toEqual(["M0 0 L10 10"])
    item.d = "M0 0 L5 5"
    drawItem(ctx, item, dc)
    expect(built).toEqual(["M0 0 L10 10", "M0 0 L5 5"])
  })

  it("builds a polygon once", () => {
    const item = { type: "polygon", points: "0,0 10,0 10,10" } as SvgItem
    drawItem(ctx, item, dc)
    drawItem(ctx, item, dc)
    expect(built).toHaveLength(1)
  })
})
