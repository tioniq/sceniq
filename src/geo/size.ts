import { Point } from "./point"

export interface SizeLike {
  readonly width: number
  readonly height: number
}

/** An immutable width and height. */
export class Size implements SizeLike {
  constructor(
    public readonly width: number,
    public readonly height: number
  ) {}

  get aspectRatio(): number {
    return this.width / this.height
  }

  get isLandscape(): boolean {
    return this.width > this.height
  }

  get isPortrait(): boolean {
    return this.height > this.width
  }

  get isSquare(): boolean {
    return this.width === this.height
  }

  get isWide(): boolean {
    return this.width > this.height
  }

  get isTall(): boolean {
    return this.height > this.width
  }

  get isZero(): boolean {
    return this.width === 0 || this.height === 0
  }

  equals(other: Size): boolean {
    return this.width === other.width && this.height === other.height
  }

  scale(factor: number): Size

  scale(factor: Point): Size

  scale(factorX: number, factorY: number): Size

  scale(factorX: Point | number, factorY?: number | undefined): Size {
    if (typeof factorX === "object") {
      return new Size(this.width * factorX.x, this.height * factorX.y)
    }
    if (factorY == undefined) {
      // noinspection JSSuspiciousNameCombination
      factorY = factorX
    }
    return new Size(this.width * factorX, this.height * factorY)
  }

  add(size: Size): Size {
    return new Size(this.width + size.width, this.height + size.height)
  }

  subtract(size: Size): Size {
    return new Size(this.width - size.width, this.height - size.height)
  }

  toPoint(): Point {
    return new Point(this.width, this.height)
  }

  with(overrides?: Partial<Size>): Size {
    if (!overrides) {
      return new Size(this.width, this.height)
    }
    return new Size(overrides.width ?? this.width, overrides.height ?? this.height)
  }

  round(): Size {
    return new Size(Math.round(this.width), Math.round(this.height))
  }

  withPadding(all: number): Size

  withPadding(vertical: number, horizontal: number): Size

  withPadding(vertical: number, horizontal?: number): Size {
    if (horizontal === undefined) {
      horizontal = vertical
    }
    return new Size(this.width + horizontal * 2, this.height + vertical * 2)
  }

  public toString(): string {
    return `Size(${this.width}, ${this.height})`
  }

  static readonly zero: Size = /* @__PURE__ */ new Size(0, 0)

  static fromPoint(point: Point): Size {
    return new Size(point.x, point.y)
  }

  static fromPoints(p1: Point, p2: Point): Size {
    const width = Math.abs(p2.x - p1.x)
    const height = Math.abs(p2.y - p1.y)
    return new Size(width, height)
  }

  static from(values: { width: number; height: number }): Size {
    return new Size(values.width, values.height)
  }

  static square(size: number): Size {
    return new Size(size, size)
  }
}
