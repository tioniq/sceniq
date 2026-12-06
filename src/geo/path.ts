import { RectBounds } from "../graphics/rect-bounds"
import { Point } from "./point"

/**
 * One step of a path, as in SVG and the canvas API: `M` starts a subpath, `L` draws a straight line,
 * `Q` a quadratic Bézier with one control point, `C` a cubic Bézier with two, and `Z` closes the
 * subpath. Coordinates are absolute.
 */
export type PathCommand =
  | { readonly type: "M"; readonly to: Point }
  | { readonly type: "L"; readonly to: Point }
  | { readonly type: "Q"; readonly control: Point; readonly to: Point }
  | { readonly type: "C"; readonly control1: Point; readonly control2: Point; readonly to: Point }
  | { readonly type: "Z" }

/** A path through `points` in straight lines. */
export function polylinePath(points: ReadonlyArray<Point>, closed = false): PathCommand[] {
  const path: PathCommand[] = []
  for (let i = 0; i < points.length; i++) {
    path.push({ type: i === 0 ? "M" : "L", to: points[i] })
  }
  if (closed && points.length > 2) {
    path.push({ type: "Z" })
  }
  return path
}

/** A quadratic Bézier curve from `from` to `to`, pulled towards `control`. */
export function quadraticPath(from: Point, control: Point, to: Point): PathCommand[] {
  return [
    { type: "M", to: from },
    { type: "Q", control, to },
  ]
}

/** A cubic Bézier curve from `from` to `to`, leaving towards `control1` and arriving from `control2`. */
export function cubicPath(from: Point, control1: Point, control2: Point, to: Point): PathCommand[] {
  return [
    { type: "M", to: from },
    { type: "C", control1, control2, to },
  ]
}

/** Traces `path` on a canvas context (after `beginPath`). */
export function tracePath(
  context: CanvasRenderingContext2D | Path2D | OffscreenCanvasRenderingContext2D,
  path: ReadonlyArray<PathCommand>,
): void {
  for (const command of path) {
    switch (command.type) {
      case "M":
        context.moveTo(command.to.x, command.to.y)
        break
      case "L":
        context.lineTo(command.to.x, command.to.y)
        break
      case "Q":
        context.quadraticCurveTo(command.control.x, command.control.y, command.to.x, command.to.y)
        break
      case "C":
        context.bezierCurveTo(
          command.control1.x,
          command.control1.y,
          command.control2.x,
          command.control2.y,
          command.to.x,
          command.to.y,
        )
        break
      case "Z":
        context.closePath()
        break
    }
  }
}

/** Straight segments per curve when flattening; enough to stay within a fraction of a pixel of typical edges. */
const CURVE_SEGMENTS = 32

/**
 * The path as polylines, one per subpath: curves are replaced by `segments` straight pieces each.
 */
export function flattenPath(path: ReadonlyArray<PathCommand>, segments: number = CURVE_SEGMENTS): Point[][] {
  const result: Point[][] = []
  let current: Point[] | null = null
  let start: Point | null = null
  let last: Point | null = null
  const ensure = (): Point[] => {
    if (!current) {
      current = last ? [last] : []
      result.push(current)
    }
    return current
  }
  for (const command of path) {
    switch (command.type) {
      case "M":
        current = [command.to]
        result.push(current)
        start = last = command.to
        break
      case "L":
        ensure().push(command.to)
        last = command.to
        break
      case "Q": {
        const points = ensure()
        const p0 = last ?? command.control
        for (let i = 1; i <= segments; i++) {
          points.push(quadraticPoint(p0, command.control, command.to, i / segments))
        }
        last = command.to
        break
      }
      case "C": {
        const points = ensure()
        const p0 = last ?? command.control1
        for (let i = 1; i <= segments; i++) {
          points.push(cubicPoint(p0, command.control1, command.control2, command.to, i / segments))
        }
        last = command.to
        break
      }
      case "Z":
        if (current && start) {
          ;(current as Point[]).push(start)
        }
        current = null
        last = start
        break
    }
  }
  return result
}

/** The point at `t` (0 to 1) along a quadratic Bézier. */
export function quadraticPoint(p0: Point, p1: Point, p2: Point, t: number): Point {
  const u = 1 - t
  return new Point(u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y)
}

/** The point at `t` (0 to 1) along a cubic Bézier. */
export function cubicPoint(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return new Point(a * p0.x + b * p1.x + c * p2.x + d * p3.x, a * p0.y + b * p1.y + c * p2.y + d * p3.y)
}

/** The distance from `point` to the segment from `a` to `b`. */
export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  let t = lengthSquared === 0 ? 0 : ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared
  t = t < 0 ? 0 : Math.min(t, 1)
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

/** The shortest distance from `point` to the stroke of the flattened path: its centre line. */
export function distanceToPolylines(point: Point, polylines: ReadonlyArray<ReadonlyArray<Point>>): number {
  let best = Infinity
  for (const line of polylines) {
    if (line.length === 1) {
      best = Math.min(best, point.distance(line[0]))
      continue
    }
    for (let i = 1; i < line.length; i++) {
      const distance = distanceToSegment(point, line[i - 1], line[i])
      if (distance < best) {
        best = distance
      }
    }
  }
  return best
}

/** The smallest rectangle around the flattened path; zero when the path is empty. */
export function polylinesBounds(polylines: ReadonlyArray<ReadonlyArray<Point>>): RectBounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const line of polylines) {
    for (const p of line) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
  }
  return minX === Infinity ? RectBounds.zero : RectBounds.fromPoints(minX, minY, maxX, maxY)
}

/** Where the path ends and the direction it arrives in (a unit vector); null for a path without length. */
export function pathEnd(path: ReadonlyArray<PathCommand>): { point: Point; direction: Point } | null {
  let previous: Point | null = null
  let last: { point: Point; direction: Point } | null = null
  for (const command of path) {
    if (command.type === "Z" || command.type === "M") {
      previous = command.type === "M" ? command.to : previous
      continue
    }
    const candidates =
      command.type === "L"
        ? [previous]
        : command.type === "Q"
          ? [command.control, previous]
          : [command.control2, command.control1, previous]
    const direction = directionTo(candidates, command.to)
    if (direction) {
      last = { point: command.to, direction }
    }
    previous = command.to
  }
  return last
}

/** Where the path starts and the direction it leaves in, pointing back out of it (a unit vector). */
export function pathStart(path: ReadonlyArray<PathCommand>): { point: Point; direction: Point } | null {
  let start: Point | null = null
  for (const command of path) {
    if (command.type === "M") {
      start = command.to
      continue
    }
    if (command.type === "Z" || !start) {
      continue
    }
    const candidates =
      command.type === "L"
        ? [command.to]
        : command.type === "Q"
          ? [command.control, command.to]
          : [command.control1, command.control2, command.to]
    const direction = directionTo(candidates, start)
    if (direction) {
      return { point: start, direction }
    }
  }
  return null
}

/** The unit vector from the first of `from` that differs from `to`, towards `to`. */
function directionTo(from: ReadonlyArray<Point | null>, to: Point): Point | null {
  for (const p of from) {
    if (!p) {
      continue
    }
    const dx = to.x - p.x
    const dy = to.y - p.y
    const length = Math.hypot(dx, dy)
    if (length > 1e-9) {
      return new Point(dx / length, dy / length)
    }
  }
  return null
}
