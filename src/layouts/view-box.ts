import { clamp } from "../utils/math"
import { Size } from "../geo/size"

export type ViewSize = number | "max" | "min"

/**
 * How big a view wants to be, per axis: a number of units, `"min"` (as small as its content, like
 * CSS `fit-content`) or `"max"` (as large as its parent allows, like `stretch`), within a minimum and a
 * maximum. A parent narrows its children's boxes with {@link constrainBy} before measuring them.
 *
 * Usual boxes: {@link strictSize} (a fixed size), {@link wrap} (fit the content), {@link stretch}
 * (fill the parent) and {@link fromOptional} (a size with optional limits).
 */
export class ViewBox {
  static readonly min: ViewBox = /* @__PURE__ */ new ViewBox("min", "min", 0, 0, Infinity, Infinity)
  static readonly max: ViewBox = /* @__PURE__ */ new ViewBox("max", "max", 0, 0, Infinity, Infinity)
  static readonly zero: ViewBox = /* @__PURE__ */ new ViewBox(0, 0, 0, 0, 0, 0)

  readonly minWidth: number
  readonly minHeight: number
  readonly width: ViewSize
  readonly height: ViewSize
  readonly maxWidth: number
  readonly maxHeight: number

  constructor(
    width: ViewSize,
    height: ViewSize,
    minWidth: number,
    minHeight: number,
    maxWidth: number,
    maxHeight: number
  ) {
    this.width = width
    this.height = height
    this.minWidth = minWidth
    this.minHeight = minHeight
    this.maxWidth = maxWidth
    this.maxHeight = maxHeight
  }

  getRealWidth(preferred?: number): number {
    if (this.width === "max") {
      return this.maxWidth
    }
    if (this.width === "min") {
      return clamp(preferred ?? 0, this.minWidth, this.maxWidth)
    }
    return this.width
  }

  getRealHeight(preferred?: number): number {
    if (this.height === "max") {
      return this.maxHeight
    }
    if (this.height === "min") {
      return clamp(preferred ?? 0, this.minHeight, this.maxHeight)
    }
    return this.height
  }

  getRealSize(preferred?: Size): Size {
    return new Size(this.getRealWidth(preferred?.width), this.getRealHeight(preferred?.height))
  }

  cut(width: number, height: number): ViewBox {
    return new ViewBox(
      typeof this.width === "number" ? Math.max(0, this.width - width) : this.width,
      typeof this.height === "number" ? Math.max(0, this.height - height) : this.height,
      Math.max(0, this.minWidth - width),
      Math.max(0, this.minHeight - height),
      Math.max(0, this.maxWidth - width),
      Math.max(0, this.maxHeight - height)
    )
  }

  with(overrides: {
    width?: ViewSize
    height?: ViewSize
    minWidth?: number
    minHeight?: number
    maxWidth?: number
    maxHeight?: number
  }): ViewBox {
    return new ViewBox(
      overrides.width ?? this.width,
      overrides.height ?? this.height,
      overrides.minWidth ?? this.minWidth,
      overrides.minHeight ?? this.minHeight,
      overrides.maxWidth ?? this.maxWidth,
      overrides.maxHeight ?? this.maxHeight
    )
  }

  constrainBy(container: ViewBox): ViewBox {
    const width = constrainBy(
      {
        value: this.width,
        min: this.minWidth,
        max: this.maxWidth,
      },
      {
        value: container.width,
        min: container.minWidth,
        max: container.maxWidth,
      }
    )
    const height = constrainBy(
      {
        value: this.height,
        min: this.minHeight,
        max: this.maxHeight,
      },
      {
        value: container.height,
        min: container.minHeight,
        max: container.maxHeight,
      }
    )
    return new ViewBox(width.value, height.value, width.min, height.min, width.max, height.max)
  }

  equals(other: ViewBox): boolean {
    return (
      this.width === other.width &&
      this.height === other.height &&
      this.minWidth === other.minWidth &&
      this.minHeight === other.minHeight &&
      this.maxWidth === other.maxWidth &&
      this.maxHeight === other.maxHeight
    )
  }

  static strict(width: ViewSize, height: ViewSize): ViewBox {
    if (typeof width === "number" && typeof height === "number") {
      return new ViewBox(width, height, width, height, width, height)
    }
    return new ViewBox(width, height, 0, 0, Infinity, Infinity)
  }

  //
  // static lenient(width: ViewSize, height: ViewSize): ViewBox {
  //   return new ViewBox(width, height, "min", "min", "max", "max")
  // }

  static stretch(minWidth?: number, minHeight?: number): ViewBox {
    return new ViewBox("max", "max", minWidth ?? 0, minHeight ?? 0, Infinity, Infinity)
  }

  static wrap(minWidth?: number, minHeight?: number): ViewBox {
    return new ViewBox("min", "min", minWidth ?? 0, minHeight ?? 0, Infinity, Infinity)
  }

  static strictSize(size: Size): ViewBox {
    return new ViewBox(size.width, size.height, size.width, size.height, size.width, size.height)
  }

  static wrapSize(size: Size): ViewBox {
    return new ViewBox("min", "min", size.width, size.height, Infinity, Infinity)
  }

  static simple(width: ViewSize, height: ViewSize): ViewBox {
    return new ViewBox(width, height, 0, 0, Infinity, Infinity)
  }

  static fromOptionalObject(box: {
    width: ViewSize
    height: ViewSize
    minWidth?: number
    minHeight?: number
    maxWidth?: number
    maxHeight?: number
  }): ViewBox {
    return ViewBox.fromOptional(box.width, box.height, box.minWidth, box.minHeight, box.maxWidth, box.maxHeight)
  }

  static fromOptional(
    width: ViewSize,
    height: ViewSize,
    minWidth?: number,
    minHeight?: number,
    maxWidth?: number,
    maxHeight?: number
  ): ViewBox {
    if (minWidth == undefined) {
      minWidth = typeof width === "number" ? width : 0
    } else {
      if (typeof width === "number" && width < minWidth) {
        width = minWidth
      }
    }
    if (minHeight == undefined) {
      minHeight = typeof height === "number" ? height : 0
    } else {
      if (typeof height === "number" && height < minHeight) {
        height = minHeight
      }
    }
    if (maxWidth == undefined) {
      maxWidth = typeof width === "number" ? width : Infinity
    } else {
      if (typeof width === "number" && width > maxWidth) {
        width = maxWidth
      }
    }
    if (maxHeight == undefined) {
      maxHeight = typeof height === "number" ? height : Infinity
    } else {
      if (typeof height === "number" && height > maxHeight) {
        height = maxHeight
      }
    }
    return new ViewBox(width, height, minWidth, minHeight, maxWidth, maxHeight)
  }
}

interface ConstrainViewSize {
  value: ViewSize
  min: number
  max: number
}

function constrainBy(viewSize: ConstrainViewSize, containerSize: ConstrainViewSize): ConstrainViewSize {
  if (viewSize.value === "min") {
    const containerMax =
      typeof containerSize.value === "number"
        ? Math.min(viewSize.max, containerSize.value, containerSize.max)
        : Math.min(viewSize.max, containerSize.max)
    return {
      value: "min",
      min: viewSize.min,
      max: Math.max(containerMax, viewSize.min),
    }
  }
  if (viewSize.value === "max") {
    if (containerSize.value === "min") {
      const containerMax = Math.min(viewSize.max, containerSize.max)
      return {
        value: "min",
        min: viewSize.min,
        max: Math.max(containerMax, viewSize.min),
      }
    }
    if (containerSize.value === "max") {
      return {
        value: "max",
        min: Math.max(viewSize.min, containerSize.min),
        max: Math.min(viewSize.max, containerSize.max),
      }
    }
    return {
      value: "max",
      min: Math.max(viewSize.min, containerSize.min),
      max: Math.min(viewSize.max, containerSize.value, containerSize.max),
    }
  }
  if (containerSize.value === "min") {
    const max = Math.max(viewSize.min, Math.min(viewSize.max, containerSize.max))
    const min = Math.min(max, Math.max(viewSize.min, containerSize.min))
    const value = clamp(viewSize.value, min, max)
    return {
      value: value,
      min: min,
      max: max,
    }
  }
  if (containerSize.value === "max") {
    const max = Math.max(viewSize.min, Math.min(viewSize.max, containerSize.max))
    const min = Math.min(max, Math.max(viewSize.min, containerSize.min))
    const value = clamp(viewSize.value, min, max)
    return {
      value: value,
      min: min,
      max: max,
    }
  }
  const max = Math.max(viewSize.min, Math.min(viewSize.max, containerSize.max))
  const min = Math.min(max, Math.max(viewSize.min, containerSize.min))
  const value = clamp(viewSize.value, min, max)
  return {
    value: value,
    min: min,
    max: max,
  }
}
