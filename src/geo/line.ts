import { Point } from "./point"

export class Line {
  constructor(
    public readonly x1: number,
    public readonly y1: number,
    public readonly x2: number,
    public readonly y2: number
  ) {}

  get point1(): Point {
    return new Point(this.x1, this.y1)
  }

  get point2(): Point {
    return new Point(this.x2, this.y2)
  }

  get length(): number {
    return Math.sqrt((this.x2 - this.x1) ** 2 + (this.y2 - this.y1) ** 2)
  }

  get angle(): number {
    return Math.atan2(this.y2 - this.y1, this.x2 - this.x1)
  }

  contains(point: Point): boolean {
    const minX = Math.min(this.x1, this.x2)
    const maxX = Math.max(this.x1, this.x2)
    const minY = Math.min(this.y1, this.y2)
    const maxY = Math.max(this.y1, this.y2)
    return point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY
  }

  getIntersectionLengthWith(line: Line): number {
    // if (!this.isOnTheSameLineWith(line)) {
    //   return 0
    // }
    return this._getIntersectionLengthWith(line) || line._getIntersectionLengthWith(this)
  }

  private _getIntersectionLengthWith(line: Line): number {
    if (this.contains(line.point1)) {
      if (this.contains(line.point2)) {
        return line.length
      }
      if (line.contains(this.point2)) {
        return line.point1.distance(this.point2)
      }
      return line.point1.distance(this.point1)
    }
    if (this.contains(line.point2)) {
      if (line.contains(this.point2)) {
        return line.point2.distance(this.point2)
      }
      return line.point2.distance(this.point1)
    }
    return 0
  }

  intersectsMoreThanOnceWith(line: Line): boolean {
    // return this.intersectsWith(line)
    return this.getIntersectionLengthWith(line) > 0
  }

  getIntersectionWith(line: Line): Point | null {
    const px =
      ((this.x1 * this.y2 - this.y1 * this.x2) * (line.x1 - line.x2) -
        (this.x1 - this.x2) * (line.x1 * line.y2 - line.y1 * line.x2)) /
      ((this.x1 - this.x2) * (line.y1 - line.y2) - (this.y1 - this.y2) * (line.x1 - line.x2))
    const py =
      ((this.x1 * this.y2 - this.y1 * this.x2) * (line.y1 - line.y2) -
        (this.y1 - this.y2) * (line.x1 * line.y2 - line.y1 * line.x2)) /
      ((this.x1 - this.x2) * (line.y1 - line.y2) - (this.y1 - this.y2) * (line.x1 - line.x2))
    if (Number.isNaN(px) || Number.isNaN(py)) {
      return null
    }
    return new Point(px, py)
  }

  static fromPoints(p1: Point, p2: Point): Line {
    return new Line(p1.x, p1.y, p2.x, p2.y)
  }

  static readonly zero: Line = /* @__PURE__ */ new Line(0, 0, 0, 0)
}
