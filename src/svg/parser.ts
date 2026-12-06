import { DrawableContent } from "../drawable"
import { Point } from "../geo/point"
import { Size } from "../geo/size"
import { type DrawState, View, type ViewOptions } from "../view"
import type { IVary, VarOrVal } from "@tioniq/eventiq"
import type { Color } from "../color/color"

import { buildDrawContext, type DrawContext, withCustomFill } from "./svg-draw-context"
import { drawItems } from "./svg-draw"
import { parseChildren, parseLength, parseXml } from "./svg-parser-helpers"
import { escapeXml, itemToRawSvg } from "./svg-serializer"
import type { SvgItem, SvgPath } from "./svg-types"

// Re-export all types so existing consumers still work from this file
export type {
  SvgCircle,
  SvgClipPath,
  SvgDefs,
  SvgEllipse,
  SvgGroup,
  SvgItem,
  SvgLine,
  SvgMask,
  SvgPath,
  SvgPolygon,
  SvgPolyline,
  SvgRect,
  SvgStyleAttrs,
  SvgText,
  SvgTransform,
  SvgTransformOp,
  SvgUse,
} from "./svg-types"

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface SvgCreateViewOptions extends ViewOptions {
  originalSize?: Size
  fill?: VarOrVal<string | Color | null>
}

export interface Svg {
  size: Size
  items: SvgItem[]
  fill?: string | null

  createView(options?: SvgCreateViewOptions): View
  createDrawableContent(location?: Point, scale?: Point): DrawableContent

  with(overrides?: {
    size?: Size
    paths?: SvgPath[]
    fill?: string | null
    lineWidth?: number | null
    lineCap?: CanvasLineCap | null
    lineJoin?: CanvasLineJoin | null
  }): Svg

  copy(): Svg
  toRawSvg(): string
}

// ---------------------------------------------------------------------------
// SvgImpl
// ---------------------------------------------------------------------------

class SvgImpl implements Svg {
  readonly size: Size
  readonly items: SvgItem[]
  readonly fill?: string | null
  readonly lineWidth?: number | null
  readonly lineCap?: CanvasLineCap | null
  readonly lineJoin?: CanvasLineJoin | null

  /**
   * DrawContext is built once from item definitions (masks, clipPaths, defs).
   * It is shared across SvgView and SvgDrawableContent – no per-frame allocation.
   */
  private readonly _baseDrawContext: DrawContext

  constructor(
    size: Size,
    items: SvgItem[],
    fill?: string | null,
    lineWidth?: number | null,
    lineCap?: CanvasLineCap | null,
    lineJoin?: CanvasLineJoin | null
  ) {
    this.size = size
    this.items = items
    this.fill = fill
    this.lineWidth = lineWidth
    this.lineCap = lineCap
    this.lineJoin = lineJoin
    this._baseDrawContext = buildDrawContext(
      items,
      fill ?? null,
      lineWidth ?? 1,
      lineCap ?? "butt",
      lineJoin ?? "miter"
    )
  }

  createView(options?: SvgCreateViewOptions): View {
    const size = options?.originalSize ?? this.size
    return new SvgView({
      ...options,
      originalSize: size,
      items: this.items,
      fill: options?.fill !== undefined ? options.fill : (this.fill ?? null),
      baseDrawContext: this._baseDrawContext,
      size: options?.size ?? size,
    })
  }

  createDrawableContent(location?: Point, scale?: Point): DrawableContent {
    return new SvgDrawableContent(
      location ?? Point.zero,
      scale ?? Point.one,
      this.size,
      this.items,
      this._baseDrawContext
    )
  }

  with(overrides?: {
    size?: Size
    paths?: SvgPath[]
    fill?: string | null
    lineWidth?: number | null
    lineCap?: CanvasLineCap | null
    lineJoin?: CanvasLineJoin | null
  }): Svg {
    if (!overrides) {
      return new SvgImpl(this.size, this.items, this.fill, this.lineWidth, this.lineCap, this.lineJoin)
    }
    return new SvgImpl(
      overrides.size ?? this.size,
      overrides.paths ?? this.items,
      overrides.fill !== undefined ? overrides.fill : this.fill,
      overrides.lineWidth !== undefined ? overrides.lineWidth : this.lineWidth,
      overrides.lineCap !== undefined ? overrides.lineCap : this.lineCap,
      overrides.lineJoin !== undefined ? overrides.lineJoin : this.lineJoin
    )
  }

  copy(): Svg {
    return new SvgImpl(this.size, this.items.map(deepCopyItem), this.fill, this.lineWidth, this.lineCap, this.lineJoin)
  }

  toRawSvg(): string {
    const fillAttr = this.fill ? ` fill="${escapeXml(this.fill)}"` : ""
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.size.width}" height="${this.size.height}"` +
      ` viewBox="0 0 ${this.size.width} ${this.size.height}"${fillAttr}>` +
      this.items.map(itemToRawSvg).join("") +
      `</svg>`
    )
  }
}

function deepCopyItem(item: SvgItem): SvgItem {
  if (item.type === "g" || item.type === "mask" || item.type === "clipPath" || item.type === "defs") {
    return { ...item, children: item.children.map(deepCopyItem) }
  }
  return { ...item }
}

// ---------------------------------------------------------------------------
// SvgView
// ---------------------------------------------------------------------------

interface SvgViewOptions extends ViewOptions {
  originalSize: Size
  items: SvgItem[]
  fill: VarOrVal<string | Color | null>
  baseDrawContext: DrawContext
}

class SvgView extends View {
  private readonly _items: SvgItem[]
  private readonly _fill: IVary<string | Color | null>
  private readonly _originalSize: Size
  private readonly _baseDrawContext: DrawContext

  constructor(options: SvgViewOptions) {
    super(options)
    this._originalSize = options.originalSize
    this._fill = this.createVary(options.fill ?? null)
    this._items = options.items
    this._baseDrawContext = options.baseDrawContext
  }

  doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const { width, height } = state.localBounds.size
    const scaleX = width / this._originalSize.width
    const scaleY = height / this._originalSize.height

    if (scaleX === 0 || scaleY === 0) {
      return
    }

    // Scaled back by setting the transform, not by 1/scale: the rounding of that would stay in the
    // layer's transform and add up over the frames of an animation.
    const needsScale = scaleX !== 1 || scaleY !== 1
    const saved = needsScale ? context.getTransform() : null
    if (needsScale) {
      context.scale(scaleX, scaleY)
    }

    // Update only the reactive customFill; all Maps are reused from the base context
    const dc = withCustomFill(this._baseDrawContext, this._fill.value)
    drawItems(context, this._items, dc)

    if (saved) {
      context.setTransform(saved)
    }
  }
}

// ---------------------------------------------------------------------------
// SvgDrawableContent
// ---------------------------------------------------------------------------

class SvgDrawableContent extends DrawableContent {
  private readonly _location: Point
  private readonly _scale: Point
  private readonly _svgSize: Size
  private readonly _items: SvgItem[]
  private readonly _baseDrawContext: DrawContext

  constructor(location: Point, scale: Point, svgSize: Size, items: SvgItem[], baseDrawContext: DrawContext) {
    super()
    this._location = location
    this._scale = scale
    this._svgSize = svgSize
    this._items = items
    this._baseDrawContext = baseDrawContext
  }

  get size(): Size {
    return this._svgSize.scale(this._scale)
  }

  draw(context: CanvasRenderingContext2D): void {
    const { x, y } = this._location
    const saved = context.getTransform()
    context.translate(x, y)

    const { x: sx, y: sy } = this._scale
    const needsScale = sx !== 1 || sy !== 1
    if (needsScale) {
      context.scale(sx, sy)
    }

    // customFill is null for DrawableContent (static, no reactive override)
    drawItems(context, this._items, this._baseDrawContext)

    context.setTransform(saved)
  }
}

// ---------------------------------------------------------------------------
// parseSvg – public entry point
// ---------------------------------------------------------------------------

export function parseSvg(str: string): Svg {
  if (typeof globalThis.DOMParser === "undefined") {
    // Outside a DOM there is nothing to parse with; the declared type does not admit this null.
    return null as unknown as Svg
  }
  const rootElement = parseXml(str)

  // ------------------------------------------------------------------
  // Dimension resolution strategy (matches browser SVG rendering):
  //   1. viewBox wins – it defines the coordinate space
  //   2. Fall back to explicit width / height attributes
  //   3. Default to 24 if nothing else is available
  //
  // parseFloat strips unit suffixes such as "px" and "em" ("800px" is 800).
  // ------------------------------------------------------------------

  let width = 0
  let height = 0

  const viewBoxAttr = rootElement.getAttribute("viewBox")
  if (viewBoxAttr) {
    const vb = viewBoxAttr
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (vb.length === 4) {
      width = vb[2]
      height = vb[3]
    }
  }

  if (!width) {
    width = parseLength(rootElement.getAttribute("width") ?? "") ?? 0
  }
  if (!height) {
    height = parseLength(rootElement.getAttribute("height") ?? "") ?? 0
  }

  width = width || 24
  height = height || 24

  const fill = rootElement.getAttribute("fill")
  const items: SvgItem[] = parseChildren(rootElement)
  return new SvgImpl(new Size(width, height), items, fill)
}
