import type { PathCommand } from "./path"
import { Point } from "./point"

/** How many parameters each SVG path command takes per repeat. */
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }

/**
 * Parses SVG path data (the `d` attribute) into absolute {@link PathCommand}s, for {@link PathView},
 * {@link flattenPath}, {@link polylinesBounds}, {@link pathStart} and {@link pathEnd}.
 *
 * The whole grammar is read: `M L H V C S Q T A Z`, absolute (upper case) and relative (lower case),
 * repeated parameters without the letter (after `M` they are lines), and numbers as SVG writes them
 * (`1e-3`, `.5.5` for 0.5 and 0.5, `-1-2`, packed arc flags such as `a1 1 0 0110 10`). `H` and `V` become
 * `L`, `S` and `T` become `C` and `Q` with their reflected control points, and arcs become cubic
 * Béziers (one per quarter turn at most, within a hair of the true ellipse); an arc with a zero radius
 * is a line. As browsers do, data with an error is used up to the error, and data that does not start
 * with a move gives an empty path.
 *
 * ```ts
 * new PathView({ path: parsePathData("M10 10 h80 a10 10 0 0 1 10 10 v40"), strokeColor: "#333" })
 * ```
 */
export function parsePathData(d: string): PathCommand[] {
  const result: PathCommand[] = []
  const length = d.length
  let index = 0

  const skipSeparators = (): void => {
    while (index < length) {
      const c = d.charCodeAt(index)
      // Space, tab, line feed, form feed, carriage return, comma.
      if (c === 32 || c === 9 || c === 10 || c === 12 || c === 13 || c === 44) {
        index++
      } else {
        break
      }
    }
  }
  const isDigit = (c: number) => c >= 48 && c <= 57
  /** A number at `index`, or NaN (leaving `index`) when there is none. */
  const readNumber = (): number => {
    skipSeparators()
    const start = index
    let i = index
    if (d[i] === "+" || d[i] === "-") i++
    let digits = 0
    while (i < length && isDigit(d.charCodeAt(i))) {
      i++
      digits++
    }
    if (d[i] === ".") {
      i++
      while (i < length && isDigit(d.charCodeAt(i))) {
        i++
        digits++
      }
    }
    if (digits === 0) {
      return Number.NaN
    }
    if (d[i] === "e" || d[i] === "E") {
      let j = i + 1
      if (d[j] === "+" || d[j] === "-") j++
      if (j < length && isDigit(d.charCodeAt(j))) {
        while (j < length && isDigit(d.charCodeAt(j))) j++
        i = j
      }
    }
    index = i
    return Number(d.slice(start, i))
  }
  /** An arc flag: a single `0` or `1`, which needs no separator after it. */
  const readFlag = (): number => {
    skipSeparators()
    const c = d[index]
    if (c === "0" || c === "1") {
      index++
      return c === "1" ? 1 : 0
    }
    return Number.NaN
  }

  let current = Point.zero
  let subpathStart = Point.zero
  /** The control point a following `S` or `T` reflects, and which kind of command left it. */
  let lastControl: Point | null = null
  let lastKind: "C" | "Q" | null = null
  let command = ""

  skipSeparators()
  while (index < length) {
    const c = d[index]
    const upper = c.toUpperCase()
    if (ARITY[upper] !== undefined) {
      command = c
      index++
    } else if (!command || command === "Z" || command === "z") {
      // Numbers with no command to repeat, or something that is not path data: stop here.
      break
    }
    if (result.length === 0 && command !== "M" && command !== "m") {
      return result
    }
    const type = command.toUpperCase()
    const relative = command !== type
    if (type === "Z") {
      result.push({ type: "Z" })
      current = subpathStart
      lastControl = null
      lastKind = null
      skipSeparators()
      continue
    }
    const values: number[] = []
    for (let i = 0; i < ARITY[type]; i++) {
      const value = type === "A" && (i === 3 || i === 4) ? readFlag() : readNumber()
      if (Number.isNaN(value)) {
        return result
      }
      values.push(value)
    }
    const point = (x: number, y: number) => (relative ? new Point(current.x + x, current.y + y) : new Point(x, y))
    let control: Point | null = null
    let kind: "C" | "Q" | null = null
    switch (type) {
      case "M": {
        current = subpathStart = point(values[0], values[1])
        result.push({ type: "M", to: current })
        // Further pairs after a move are lines, relative when the move was.
        command = relative ? "l" : "L"
        break
      }
      case "L":
        current = point(values[0], values[1])
        result.push({ type: "L", to: current })
        break
      case "H":
        current = new Point(relative ? current.x + values[0] : values[0], current.y)
        result.push({ type: "L", to: current })
        break
      case "V":
        current = new Point(current.x, relative ? current.y + values[0] : values[0])
        result.push({ type: "L", to: current })
        break
      case "C": {
        const control1 = point(values[0], values[1])
        control = point(values[2], values[3])
        current = point(values[4], values[5])
        result.push({ type: "C", control1, control2: control, to: current })
        kind = "C"
        break
      }
      case "S": {
        const control1 = lastKind === "C" && lastControl ? reflect(lastControl, current) : current
        control = point(values[0], values[1])
        current = point(values[2], values[3])
        result.push({ type: "C", control1, control2: control, to: current })
        kind = "C"
        break
      }
      case "Q":
        control = point(values[0], values[1])
        current = point(values[2], values[3])
        result.push({ type: "Q", control, to: current })
        kind = "Q"
        break
      case "T":
        control = lastKind === "Q" && lastControl ? reflect(lastControl, current) : current
        current = point(values[0], values[1])
        result.push({ type: "Q", control, to: current })
        kind = "Q"
        break
      case "A": {
        const to = point(values[5], values[6])
        arcToCubics(result, current, values[0], values[1], values[2], values[3] === 1, values[4] === 1, to)
        current = to
        break
      }
    }
    lastControl = control
    lastKind = kind
    skipSeparators()
  }
  return result
}

/** `point` mirrored through `about`. */
function reflect(point: Point, about: Point): Point {
  return new Point(2 * about.x - point.x, 2 * about.y - point.y)
}

/**
 * Appends an SVG elliptical arc from `from` to `to` as cubic Béziers, after the endpoint-to-centre
 * conversion of the SVG specification (implementation notes, F.6.5 and F.6.6).
 */
function arcToCubics(
  out: PathCommand[],
  from: Point,
  rxIn: number,
  ryIn: number,
  rotationDegrees: number,
  largeArc: boolean,
  sweep: boolean,
  to: Point,
): void {
  if (from.x === to.x && from.y === to.y) {
    return
  }
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0) {
    out.push({ type: "L", to })
    return
  }
  const phi = (rotationDegrees * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const hx = (from.x - to.x) / 2
  const hy = (from.y - to.y) / 2
  const x1 = cos * hx + sin * hy
  const y1 = -sin * hx + cos * hy
  // Radii too small to reach are scaled up just enough.
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lambda > 1) {
    const scale = Math.sqrt(lambda)
    rx *= scale
    ry *= scale
  }
  const rx2 = rx * rx
  const ry2 = ry * ry
  const numerator = rx2 * ry2 - rx2 * y1 * y1 - ry2 * x1 * x1
  const denominator = rx2 * y1 * y1 + ry2 * x1 * x1
  const coefficient = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, numerator / denominator))
  const cxPrime = (coefficient * rx * y1) / ry
  const cyPrime = (-coefficient * ry * x1) / rx
  const cx = cos * cxPrime - sin * cyPrime + (from.x + to.x) / 2
  const cy = sin * cxPrime + cos * cyPrime + (from.y + to.y) / 2
  const ux = (x1 - cxPrime) / rx
  const uy = (y1 - cyPrime) / ry
  const vx = (-x1 - cxPrime) / rx
  const vy = (-y1 - cyPrime) / ry
  const theta1 = Math.atan2(uy, ux)
  let delta = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  if (!sweep && delta > 0) {
    delta -= 2 * Math.PI
  } else if (sweep && delta < 0) {
    delta += 2 * Math.PI
  }
  const segments = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9))
  const step = delta / segments
  const k = (4 / 3) * Math.tan(step / 4)
  const at = (t: number) =>
    new Point(cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos)
  const slope = (t: number) =>
    new Point(-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos)
  let t = theta1
  let start = from
  for (let i = 0; i < segments; i++) {
    const next = t + step
    const end = i === segments - 1 ? to : at(next)
    const d1 = slope(t)
    const d2 = slope(next)
    out.push({
      type: "C",
      control1: new Point(start.x + k * d1.x, start.y + k * d1.y),
      control2: new Point(end.x - k * d2.x, end.y - k * d2.y),
      to: end,
    })
    start = end
    t = next
  }
}
