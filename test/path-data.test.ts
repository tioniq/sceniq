import { describe, expect, it } from "vitest"
import { cubicPoint, flattenPath, type PathCommand, pathEnd, pathStart, polylinesBounds } from "../src/geo/path"
import { parsePathData } from "../src/geo/path-data"
import { Point } from "../src/geo/point"

/** The commands as plain arrays, rounded, to compare easily. */
function plain(path: PathCommand[]): (string | number)[][] {
  const r = (n: number) => Math.round(n * 1000) / 1000
  return path.map(c => {
    switch (c.type) {
      case "M":
      case "L":
        return [c.type, r(c.to.x), r(c.to.y)]
      case "Q":
        return [c.type, r(c.control.x), r(c.control.y), r(c.to.x), r(c.to.y)]
      case "C":
        return [c.type, r(c.control1.x), r(c.control1.y), r(c.control2.x), r(c.control2.y), r(c.to.x), r(c.to.y)]
      case "Z":
        return ["Z"]
    }
  })
}

describe("parsePathData", () => {
  it("reads moves, lines, horizontal and vertical lines and closes, absolute and relative", () => {
    expect(plain(parsePathData("M10 20 L30 40 H50 V60 Z"))).toEqual([
      ["M", 10, 20],
      ["L", 30, 40],
      ["L", 50, 40],
      ["L", 50, 60],
      ["Z"],
    ])
    expect(plain(parsePathData("m10 20 l5 5 h10 v-10 z l1 1"))).toEqual([
      ["M", 10, 20],
      ["L", 15, 25],
      ["L", 25, 25],
      ["L", 25, 15],
      ["Z"],
      // After a close, the current point is the subpath's start.
      ["L", 11, 21],
    ])
  })

  it("repeats a command's parameters, and turns pairs after a move into lines", () => {
    expect(plain(parsePathData("M0 0 10 0 10 10"))).toEqual([
      ["M", 0, 0],
      ["L", 10, 0],
      ["L", 10, 10],
    ])
    expect(plain(parsePathData("m1 1 2 2 3 3"))).toEqual([
      ["M", 1, 1],
      ["L", 3, 3],
      ["L", 6, 6],
    ])
    expect(plain(parsePathData("M0 0 Q1 1 2 0 3 -1 4 0"))).toEqual([
      ["M", 0, 0],
      ["Q", 1, 1, 2, 0],
      ["Q", 3, -1, 4, 0],
    ])
  })

  it("reads numbers as SVG writes them", () => {
    expect(plain(parsePathData("M.5.5L-1-2l1e1,2E-1 L+3 .25e+1"))).toEqual([
      ["M", 0.5, 0.5],
      ["L", -1, -2],
      ["L", 9, -1.8],
      ["L", 3, 2.5],
    ])
    expect(plain(parsePathData("M1.5.5.5.5"))).toEqual([
      ["M", 1.5, 0.5],
      ["L", 0.5, 0.5],
    ])
    expect(plain(parsePathData("\tM 1,2\n\rL 3 , 4 "))).toEqual([
      ["M", 1, 2],
      ["L", 3, 4],
    ])
  })

  it("reads cubic and quadratic curves, and reflects the control point for S and T", () => {
    expect(plain(parsePathData("M0 0 C10 0 20 10 20 20 S30 40 40 40"))).toEqual([
      ["M", 0, 0],
      ["C", 10, 0, 20, 10, 20, 20],
      ["C", 20, 30, 30, 40, 40, 40],
    ])
    expect(plain(parsePathData("M0 0 c10 0 20 10 20 20 s10 20 20 20"))).toEqual([
      ["M", 0, 0],
      ["C", 10, 0, 20, 10, 20, 20],
      ["C", 20, 30, 30, 40, 40, 40],
    ])
    // S after something that is not a cubic uses the current point as its first control.
    expect(plain(parsePathData("M0 0 L10 0 S20 10 30 0"))[2]).toEqual(["C", 10, 0, 20, 10, 30, 0])
    expect(plain(parsePathData("M0 0 Q10 10 20 0 T40 0 t20 0"))).toEqual([
      ["M", 0, 0],
      ["Q", 10, 10, 20, 0],
      ["Q", 30, -10, 40, 0],
      ["Q", 50, 10, 60, 0],
    ])
    expect(plain(parsePathData("M0 0 T10 0"))[1]).toEqual(["Q", 0, 0, 10, 0])
  })

  it("turns arcs into cubic curves that follow the ellipse", () => {
    // A half circle of radius 10 from (0, 0) to (20, 0), sweeping clockwise on screen (through y -10).
    const path = parsePathData("M0 0 A10 10 0 0 1 20 0")
    expect(path.filter(c => c.type === "C")).toHaveLength(2)
    const end = path[path.length - 1]
    expect(end.type === "C" && end.to.equals(new Point(20, 0))).toBe(true)
    for (const line of flattenPath(path, 16)) {
      for (const p of line) expect(Math.hypot(p.x - 10, p.y)).toBeCloseTo(10, 2)
    }
    const bounds = polylinesBounds(flattenPath(path))
    expect(bounds.y).toBeCloseTo(-10, 2)
    expect(bounds.height).toBeCloseTo(10, 2)
    // The other sweep goes through y +10.
    expect(polylinesBounds(flattenPath(parsePathData("M0 0 A10 10 0 0 0 20 0"))).y).toBeCloseTo(0, 2)
  })

  it("chooses the large arc, rotates the ellipse, and scales radii too small to reach", () => {
    // Of the two circles of radius 10 through both points, the large clockwise arc runs three quarters
    // of the way round the one centred on the origin; the small one, a quarter round (10, 10).
    const large = parsePathData("M0 10 A10 10 0 1 1 10 0")
    expect(large.filter(c => c.type === "C")).toHaveLength(3)
    for (const line of flattenPath(large, 16)) {
      for (const p of line) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 2)
    }
    const small = parsePathData("M0 10 A10 10 0 0 1 10 0")
    expect(small.filter(c => c.type === "C")).toHaveLength(1)
    for (const line of flattenPath(small, 16)) {
      for (const p of line) expect(Math.hypot(p.x - 10, p.y - 10)).toBeCloseTo(10, 2)
    }
    // Radius 1 cannot span 20 units: it grows to 10, a half circle.
    const scaled = flattenPath(parsePathData("M0 0 A1 1 0 0 1 20 0"))
    for (const line of scaled) for (const p of line) expect(Math.hypot(p.x - 10, p.y)).toBeCloseTo(10, 2)
    // An ellipse 20 by 10, turned 90 degrees, is 10 wide and 20 high.
    const turned = polylinesBounds(flattenPath(parsePathData("M0 0 A20 10 90 1 1 0 40 A20 10 90 1 1 0 0")))
    expect(turned.width).toBeCloseTo(20, 1)
    expect(turned.height).toBeCloseTo(40, 1)
  })

  it("reads packed arc flags and relative arcs, and draws a line for a zero radius", () => {
    expect(plain(parsePathData("M0 0a10 10 0 0120 0"))).toEqual(plain(parsePathData("M0 0 A10 10 0 0 1 20 0")))
    expect(plain(parsePathData("M5 5 a0 10 0 0 1 10 0"))).toEqual([
      ["M", 5, 5],
      ["L", 15, 5],
    ])
    // An arc to where it starts draws nothing.
    expect(parsePathData("M5 5 A10 10 0 0 1 5 5")).toHaveLength(1)
  })

  it("keeps what came before an error, and needs a move first", () => {
    expect(plain(parsePathData("M0 0 L10 10 L20 # 30"))).toEqual([
      ["M", 0, 0],
      ["L", 10, 10],
    ])
    expect(plain(parsePathData("M0 0 L10"))).toEqual([["M", 0, 0]])
    expect(parsePathData("L10 10")).toEqual([])
    expect(parsePathData("")).toEqual([])
    expect(plain(parsePathData("M0 0 Z 5 5"))).toEqual([["M", 0, 0], ["Z"]])
    expect(plain(parsePathData("M0 0 A10 10 0 2 1 20 0"))).toEqual([["M", 0, 0]])
  })

  it("feeds the path helpers", () => {
    const path = parsePathData("M0 0 C0 10 10 10 10 0")
    expect(pathStart(path)?.point.equals(Point.zero)).toBe(true)
    expect(pathEnd(path)?.point.equals(new Point(10, 0))).toBe(true)
    expect(cubicPoint(Point.zero, new Point(0, 10), new Point(10, 10), new Point(10, 0), 0.5).y).toBeCloseTo(7.5)
  })
})
