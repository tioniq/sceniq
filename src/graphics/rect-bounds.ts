import { Point } from "../geo/point"
import { Size, type SizeLike } from "../geo/size"
import type { Indent } from "../indent/indent"

/** An immutable axis-aligned rectangle: `x`, `y`, `width`, `height`. */
export class RectBounds {
  constructor(
    public x: number,
    public y: number,
    public width: number,
    public height: number
  ) {}

  get left(): number {
    return this.x
  }

  get right(): number {
    return this.x + this.width
  }

  get top(): number {
    return this.y
  }

  get bottom(): number {
    return this.y + this.height
  }

  get size(): Size {
    return new Size(this.width, this.height)
  }

  get area(): number {
    return this.width * this.height
  }

  get centerX(): number {
    return this.x + this.width / 2
  }

  get centerY(): number {
    return this.y + this.height / 2
  }

  get center(): Point {
    return new Point(this.centerX, this.centerY)
  }

  get topLeft(): Point {
    return new Point(this.x, this.y)
  }

  get topRight(): Point {
    return new Point(this.right, this.y)
  }

  get bottomLeft(): Point {
    return new Point(this.x, this.bottom)
  }

  get bottomRight(): Point {
    return new Point(this.right, this.bottom)
  }

  contains(x: number, y: number): boolean

  contains(point: Point): boolean

  contains(x: number | Point, y?: number): boolean {
    if (typeof x === "object") {
      return this.contains(x.x, x.y)
    }
    if (y === undefined) {
      return false
    }
    return x >= this.x && x <= this.right && y >= this.y && y <= this.bottom
  }

  intersects(other: RectBounds): boolean {
    return this.x < other.right && this.right > other.x && this.y < other.bottom && this.bottom > other.y
  }

  union(other: RectBounds): RectBounds {
    const x = Math.min(this.x, other.x)
    const y = Math.min(this.y, other.y)
    const right = Math.max(this.right, other.right)
    const bottom = Math.max(this.bottom, other.bottom)
    return new RectBounds(x, y, right - x, bottom - y)
  }

  limit(bounds: RectBounds): RectBounds {
    if (!this.intersects(bounds)) {
      return RectBounds.zero
    }
    const x = Math.max(this.x, bounds.x)
    const y = Math.max(this.y, bounds.y)
    const right = Math.min(this.right, bounds.right)
    const bottom = Math.min(this.bottom, bounds.bottom)
    return new RectBounds(x, y, right - x, bottom - y)
  }

  shift(x: number, y: number): RectBounds

  shift(point: Point): RectBounds

  shift(x: number | Point, y?: number): RectBounds {
    if (x instanceof Point) {
      return new RectBounds(this.x + x.x, this.y + x.y, this.width, this.height)
    }
    // A missing y (outside the overloads) moves to NaN, as adding undefined did.
    return new RectBounds(this.x + x, this.y + (y ?? Number.NaN), this.width, this.height)
  }

  scale(factor: number): RectBounds

  scale(xFactor: number, yFactor: number): RectBounds

  scale(factor: number, yFactor?: number | undefined): RectBounds {
    if (yFactor === undefined) {
      yFactor = factor
    }
    return new RectBounds(this.x * factor, this.y * yFactor, this.width * factor, this.height * yFactor)
  }

  withPadding(padding: Indent): RectBounds

  withPadding(all: number): RectBounds

  withPadding(vertical: number, horizontal: number): RectBounds

  withPadding(vertical: number | Indent, horizontal?: number): RectBounds {
    if (typeof vertical === "object") {
      return new RectBounds(
        this.x - vertical.left,
        this.y - vertical.top,
        this.width + vertical.left + vertical.right,
        this.height + vertical.top + vertical.bottom
      )
    }
    if (horizontal === undefined) {
      horizontal = vertical
    }
    return new RectBounds(
      this.x - horizontal,
      this.y - vertical,
      this.width + horizontal * 2,
      this.height + vertical * 2
    )
  }

  withSize(size: SizeLike): RectBounds {
    return new RectBounds(this.x, this.y, size.width, size.height)
  }

  addSize(size: SizeLike): RectBounds {
    return new RectBounds(this.x, this.y, this.width + size.width, this.height + size.height)
  }

  equals(other: RectBounds): boolean {
    return this.x === other.x && this.y === other.y && this.width === other.width && this.height === other.height
  }

  public toString(): string {
    return `RectBounds(x=${this.x}, y=${this.y}, width=${this.width}, height=${this.height})`
  }

  static readonly zero: RectBounds = /* @__PURE__ */ new RectBounds(0, 0, 0, 0)

  static fromPoints(x1: number, y1: number, x2: number, y2: number): RectBounds {
    const x = Math.min(x1, x2)
    const y = Math.min(y1, y2)
    const width = Math.abs(x1 - x2)
    const height = Math.abs(y1 - y2)
    return new RectBounds(x, y, width, height)
  }

  static fromTwoPoints(point1: Point, point2: Point): RectBounds {
    const x = Math.min(point1.x, point2.x)
    const y = Math.min(point1.y, point2.y)
    const width = Math.abs(point1.x - point2.x)
    const height = Math.abs(point1.y - point2.y)
    return new RectBounds(x, y, width, height)
  }

  static fromCenter(centerX: number, centerY: number, width: number, height: number): RectBounds {
    const x = centerX - width / 2
    const y = centerY - height / 2
    return new RectBounds(x, y, width, height)
  }

  static fromBounds(bounds: { x: number; y: number; width: number; height: number }): RectBounds {
    return new RectBounds(bounds.x, bounds.y, bounds.width, bounds.height)
  }

  static from(location: Point, size: SizeLike): RectBounds {
    return new RectBounds(location.x, location.y, size.width, size.height)
  }

  static fromSize(size: SizeLike): RectBounds {
    return new RectBounds(0, 0, size.width, size.height)
  }
}
