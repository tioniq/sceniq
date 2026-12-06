// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest"
import { parseSvg } from "../src/svg"
import type { SvgCircle, SvgGroup, SvgPath, SvgRect, SvgText } from "../src/svg"

const svg = (body: string, attrs = 'viewBox="0 0 100 50"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`

describe("parseSvg", () => {
  it("throws a clear error where there is no DOMParser", () => {
    vi.stubGlobal("DOMParser", undefined)
    try {
      expect(() => parseSvg("<svg/>")).toThrow("sceniq needs DOMParser to parse SVG")
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("takes its size from the viewBox first", () => {
    expect(parseSvg(svg("", 'viewBox="0 0 100 50" width="10" height="10"')).size).toEqual({ width: 100, height: 50 })
  })

  it("falls back to width and height with units, then to 24", () => {
    expect(parseSvg(svg("", 'width="800px" height="600px"')).size).toEqual({ width: 800, height: 600 })
    expect(parseSvg(svg("", "")).size).toEqual({ width: 24, height: 24 })
  })

  it("reads shapes with their attributes", () => {
    const parsed = parseSvg(
      svg(`
        <path d="M0 0 L10 10" fill="none" stroke="#f00" stroke-width="2" stroke-linecap="round"/>
        <circle cx="5" cy="6" r="4" fill="blue"/>
        <rect x="1" y="2" width="30" height="20" rx="3"/>`),
    )
    const [path, circle, rect] = parsed.items as [SvgPath, SvgCircle, SvgRect]
    expect(path).toMatchObject({ type: "path", d: "M0 0 L10 10", fill: "none", stroke: "#f00", strokeWidth: 2, strokeLinecap: "round" })
    expect(circle).toMatchObject({ type: "circle", cx: 5, cy: 6, r: 4, fill: "blue" })
    expect(rect).toMatchObject({ type: "rect", x: 1, y: 2, width: 30, height: 20, rx: 3 })
  })

  it("reads inline styles", () => {
    const [path] = parseSvg(svg('<path d="M0 0" style="fill: #0a0; stroke-width: 3; opacity: 0.5"/>')).items as [SvgPath]
    expect(path.fill).toBe("#0a0")
    expect(path.strokeWidth).toBe(3)
    expect(path.opacity).toBe(0.5)
  })

  it("reads groups and their transforms", () => {
    const [group] = parseSvg(
      svg('<g transform="translate(10 20) scale(2) rotate(45 5 5)" fill="red"><circle cx="0" cy="0" r="1"/></g>'),
    ).items as [SvgGroup]
    expect(group.type).toBe("g")
    expect(group.fill).toBe("red")
    expect(group.children).toHaveLength(1)
    expect(group.transform?.ops).toEqual([
      { kind: "translate", tx: 10, ty: 20 },
      { kind: "scale", sx: 2, sy: 2 },
      { kind: "rotate", angle: 45, cx: 5, cy: 5 },
    ])
  })

  it("reads text", () => {
    const [text] = parseSvg(svg('<text x="4" y="12" font-size="10" text-anchor="middle">Hello</text>')).items as [SvgText]
    expect(text).toMatchObject({ type: "text", x: 4, y: 12, content: "Hello", fontSize: 10, textAnchor: "middle" })
  })

  it("keeps the root fill", () => {
    expect(parseSvg(svg("", 'viewBox="0 0 1 1" fill="currentColor"')).fill).toBe("currentColor")
  })

  it("serializes back to markup that parses to the same items", () => {
    const parsed = parseSvg(svg('<path d="M0 0 L10 10" stroke="#123456"/><circle cx="5" cy="5" r="2"/>'))
    const again = parseSvg(parsed.toRawSvg())
    expect(again.size).toEqual(parsed.size)
    expect(again.items).toEqual(parsed.items)
  })

  it("makes a view of its size", () => {
    const view = parseSvg(svg('<rect x="0" y="0" width="100" height="50"/>')).createView()
    expect(view.viewBox.value.getRealSize()).toEqual({ width: 100, height: 50 })
  })
})
