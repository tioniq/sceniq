import type { RectBounds } from "../../graphics/rect-bounds"
import { Color } from "../../color/color"
import { type DrawState, type HitTestContext, View, type ViewOptions } from "../../view"
import { ViewBox } from "../../layouts/view-box"
import { isVariableOf, type IVary, type Var, type VarOrVal } from "@tioniq/eventiq"

export type StrokeAlignment = "inner" | "center" | "outer"

export interface RoundedRectangleDrawableOptions extends ViewOptions {
  readonly radius?: VarOrVal<RectRadius>
  readonly lineWidth?: number
  readonly strokeColor?: VarOrVal<string | Color | null>
  readonly fillColor?: VarOrVal<string | Color | null>
  readonly strokeAlignment?: StrokeAlignment
  readonly lineCap?: CanvasLineCap
  readonly lineJoin?: CanvasLineJoin
  readonly lineDash?: number[]
  readonly lineDashOffset?: number
  /**
   * Whether the pointer hits the shape (inside its rounded corners), so it gets hover, the hover scale
   * and the hover cursor, and clicks. Default: true when `onClick` or `hoverCursor` is given, otherwise
   * false, so a rectangle used as a background leaves the pointer to the layout it is in.
   */
  readonly interactive?: boolean
}

export type RectRadius = number | Partial<RectRadiusCorners>

export interface RectRadiusCorners {
  readonly topLeft: number
  readonly topRight: number
  readonly bottomLeft: number
  readonly bottomRight: number
}

/**
 * A rectangle with optionally rounded corners, filled and/or stroked; a circle when the radius is
 * half its size. Colours and the radius may be variables. As a layout's background it leaves the
 * pointer alone; with `onClick`, `hoverCursor` or `interactive` it takes hover and clicks inside its
 * rounded shape.
 */
export class RoundedRectangleView extends View {
  private readonly _fillColor: IVary<string | null>
  private readonly _strokeColor: IVary<string | null>
  private _lineWidth?: number
  private _lineCap?: CanvasLineCap
  private _lineJoin?: CanvasLineJoin
  private _lineDash?: number[]
  private _lineDashOffset?: number
  private _strokeAlignment?: StrokeAlignment
  private readonly _radius: IVary<RectRadiusCorners>
  private readonly _interactive: boolean

  constructor(options?: RoundedRectangleDrawableOptions) {
    super(options)
    this._fillColor = this.createVary(
      isVariableOf<string | Color | null>(options?.fillColor)
        ? options.fillColor.map(value => (value instanceof Color ? value.toHexString() : value))
        : options?.fillColor instanceof Color
          ? options.fillColor.toHexString()
          : (options?.fillColor ?? null),
    )
    this._strokeColor = this.createVary(
      isVariableOf<string | Color | null>(options?.strokeColor)
        ? options.strokeColor.map(value => (value instanceof Color ? value.toHexString() : value))
        : options?.strokeColor instanceof Color
          ? options.strokeColor.toHexString()
          : (options?.strokeColor ?? null),
    )
    this._radius = this.createVary(isVariableOf(options?.radius)
      ? options.radius.map(getRadius)
      : getRadius(options?.radius))
    this._lineWidth = options?.lineWidth
    this._strokeAlignment = options?.strokeAlignment
    this._lineCap = options?.lineCap
    this._lineJoin = options?.lineJoin
    this._lineDash = options?.lineDash
    this._lineDashOffset = options?.lineDashOffset
    this._interactive = options?.interactive ?? (options?.onClick != null || options?.hoverCursor != null)
  }

  set bounds(value: RectBounds) {
    this.location = value.topLeft
    this.viewBox = ViewBox.strictSize(value.size)
  }

  get radius(): Var<RectRadiusCorners> {
    return this._radius
  }

  set radius(value: RectRadius) {
    this._radius.value = getRadius(value)
    this.invalidate()
  }

  get lineWidth(): number | undefined {
    return this._lineWidth
  }

  set lineWidth(value: number | undefined) {
    this._lineWidth = value
    this.invalidate()
  }

  get strokeColor(): Var<string | null> {
    return this._strokeColor
  }

  set strokeColor(value: string | undefined) {
    this._strokeColor.value = value ?? null
  }

  get fillColor(): Var<string | null> {
    return this._fillColor
  }

  set fillColor(value: string | null) {
    this._fillColor.value = value ?? null
  }

  get strokeAlignment(): StrokeAlignment | undefined {
    return this._strokeAlignment
  }

  set strokeAlignment(value: StrokeAlignment | undefined) {
    this._strokeAlignment = value
    this.invalidate()
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    context.beginPath()
    const size = state.localBounds.size
    const r = this._radius.value
    const radius = [r.topLeft, r.topRight, r.bottomRight, r.bottomLeft]
    if (this._lineCap) {
      context.lineCap = this._lineCap
    }
    if (this._lineJoin) {
      context.lineJoin = this._lineJoin
    }
    if (this._lineDashOffset) {
      context.lineDashOffset = this._lineDashOffset
    }
    let previousLineDash: number[] | null
    if (this._lineDash) {
      previousLineDash = context.getLineDash()
      context.setLineDash(this._lineDash)
    } else {
      previousLineDash = null
    }
    context.roundRect(0, 0, size.width, size.height, radius)
    const fillColor = this._fillColor.value
    if (fillColor) {
      context.fillStyle = fillColor
      context.fill()
    }
    if (this._lineWidth) {
      context.lineWidth = this._lineWidth
      const strokeColor = this._strokeColor.value
      if (strokeColor) {
        context.strokeStyle = strokeColor
      }
      if (!this._strokeAlignment || this._strokeAlignment === "center") {
        context.stroke()
      } else {
        context.closePath()
        context.beginPath()
        const halfLineWidth = this._lineWidth / 2
        if (this._strokeAlignment === "inner") {
          context.roundRect(
            halfLineWidth,
            halfLineWidth,
            size.width - this._lineWidth,
            size.height - this._lineWidth,
            radius,
          )
        } else if (this._strokeAlignment === "outer") {
          context.roundRect(
            -halfLineWidth,
            -halfLineWidth,
            size.width + this._lineWidth,
            size.height + this._lineWidth,
            radius,
          )
        }
        context.stroke()
      }
    }
    context.closePath()
    if (previousLineDash !== null) {
      context.setLineDash(previousLineDash)
    }
  }

  protected hitTest(context: HitTestContext): boolean {
    if (!this._interactive) {
      return false
    }
    // The laid-out bounds: the view box alone is unbounded when stretching and zero when wrapping.
    const bounds = context.localBounds
    return insideRoundedRect(
      context.position.x - bounds.x,
      context.position.y - bounds.y,
      bounds.width,
      bounds.height,
      this._radius.value,
    )
  }
}

export function getRadius(radius?: RectRadius): RectRadiusCorners {
  if (!radius) {
    return {
      topLeft: 0,
      topRight: 0,
      bottomLeft: 0,
      bottomRight: 0,
    }
  }
  if (typeof radius === "number") {
    return {
      topLeft: radius,
      topRight: radius,
      bottomLeft: radius,
      bottomRight: radius,
    }
  }
  return {
    topLeft: radius.topLeft ?? 0,
    topRight: radius.topRight ?? 0,
    bottomLeft: radius.bottomLeft ?? 0,
    bottomRight: radius.bottomRight ?? 0,
  }
}

/** Whether `(x, y)` lies inside a `width`×`height` rectangle at the origin with rounded corners. */
export function insideRoundedRect(x: number, y: number, width: number, height: number, radius: RectRadiusCorners): boolean {
  if (x < 0 || y < 0 || x > width || y > height) {
    return false
  }
  // Corner radii shrink together when they do not fit, as roundRect draws them.
  const fit = Math.min(
    1,
    width / Math.max(radius.topLeft + radius.topRight, 1e-9),
    width / Math.max(radius.bottomLeft + radius.bottomRight, 1e-9),
    height / Math.max(radius.topLeft + radius.bottomLeft, 1e-9),
    height / Math.max(radius.topRight + radius.bottomRight, 1e-9),
  )
  const tl = radius.topLeft * fit
  const tr = radius.topRight * fit
  const bl = radius.bottomLeft * fit
  const br = radius.bottomRight * fit
  if (x < tl && y < tl) {
    return Math.hypot(x - tl, y - tl) <= tl
  }
  if (x > width - tr && y < tr) {
    return Math.hypot(x - (width - tr), y - tr) <= tr
  }
  if (x < bl && y > height - bl) {
    return Math.hypot(x - bl, y - (height - bl)) <= bl
  }
  if (x > width - br && y > height - br) {
    return Math.hypot(x - (width - br), y - (height - br)) <= br
  }
  return true
}
