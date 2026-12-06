/** An immutable 2D point or vector. Operations return new points. */
export class Point {
  constructor(
    public readonly x: number,
    public readonly y: number
  ) {}

  get isZero(): boolean {
    return this.x === 0 && this.y === 0
  }

  get isOne(): boolean {
    return this.x === 1 && this.y === 1
  }

  get length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y)
  }

  add(point: Point): Point {
    return new Point(this.x + point.x, this.y + point.y)
  }

  subtract(point: Point): Point {
    return new Point(this.x - point.x, this.y - point.y)
  }

  multiply(scalar: number | Point): Point {
    if (typeof scalar === "number") {
      return new Point(this.x * scalar, this.y * scalar)
    }
    return new Point(this.x * scalar.x, this.y * scalar.y)
  }

  divide(scalar: number | Point): Point {
    if (typeof scalar === "number") {
      return new Point(this.x / scalar, this.y / scalar)
    }
    return new Point(this.x / scalar.x, this.y / scalar.y)
  }

  distance(point: Point): number {
    return Math.sqrt((this.x - point.x) ** 2 + (this.y - point.y) ** 2)
  }

  /** The point mirrored through the origin: `(-x, -y)`. */
  negate(): Point {
    return new Point(-this.x, -this.y)
  }

  /** The point with its coordinates swapped: `(y, x)`. */
  swap(): Point {
    return new Point(this.y, this.x)
  }

  shift(x: number, y: number): Point

  shift(point: Point): Point

  shift(x: number | Point, y?: number): Point {
    if (typeof x === "number") {
      // A missing y (outside the overloads) moves to NaN, as adding undefined did.
      return new Point(this.x + x, this.y + (y ?? Number.NaN))
    }
    return new Point(this.x + x.x, this.y + x.y)
  }

  shiftTowards(point: Point, distance: number): Point {
    const direction = point.subtract(this)
    const length = direction.distance(Point.zero)
    if (length === 0) {
      return this
    }
    return this.add(direction.divide(length).multiply(distance))
  }

  floor(): Point {
    return new Point(Math.floor(this.x), Math.floor(this.y))
  }

  ceil(): Point {
    return new Point(Math.ceil(this.x), Math.ceil(this.y))
  }

  with(overrides?: Partial<Point>): Point {
    if (!overrides) {
      return new Point(this.x, this.y)
    }
    return new Point(overrides.x ?? this.x, overrides.y ?? this.y)
  }

  distanceTo(other: Point): number {
    return Math.sqrt((this.x - other.x) ** 2 + (this.y - other.y) ** 2)
  }

  normalize(): Point {
    const length = this.length
    if (length === 0) {
      return Point.zero
    }
    return this.divide(length)
  }

  dot(point: Point): number {
    return this.x * point.x + this.y * point.y
  }

  equals(point: Point): boolean {
    return this.x === point.x && this.y === point.y
  }

  toString(): string {
    return `(${this.x}, ${this.y})`
  }

  static readonly zero: Point = /* @__PURE__ */ new Point(0, 0)

  static readonly one: Point = /* @__PURE__ */ new Point(1, 1)

  static fromDomPoint(domPoint: DOMPoint): Point {
    return new Point(domPoint.x, domPoint.y)
  }

  static from(data: { x: number; y: number }): Point {
    return new Point(data.x, data.y)
  }
}
