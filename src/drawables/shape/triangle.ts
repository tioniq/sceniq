import { type DrawState, View, type ViewOptions } from "../../view"
import { Color } from "../../color/color"
import { isVariableOf, type IVary, type VarOrVal } from "@tioniq/eventiq"
import type { StrokeAlignment } from "../rect/rounded-rectangle"

export interface TriangleViewOptions extends ViewOptions {
  readonly direction: TriangleDirection
  readonly lineWidth?: number
  readonly strokeColor?: VarOrVal<string | Color | null>
  readonly fillColor?: VarOrVal<string | Color | null>
  readonly strokeAlignment?: StrokeAlignment
  readonly lineCap?: CanvasLineCap
  readonly lineJoin?: CanvasLineJoin
  readonly lineDash?: number[]
}

export type TriangleDirection = "up" | "down" | "left" | "right"

/** An isosceles triangle filling its box, pointing up, down, left or right. */
export class TriangleView extends View {
  private readonly _fillColor: IVary<string | null>
  private readonly _direction: TriangleDirection
  private readonly _strokeColor: IVary<string | null>
  private readonly _lineWidth?: number
  private readonly _lineCap?: CanvasLineCap
  private readonly _lineJoin?: CanvasLineJoin
  private readonly _lineDash?: number[]

  constructor(options: TriangleViewOptions) {
    super(options)
    this._fillColor = this.createVary(
      isVariableOf<string | Color | null>(options.fillColor)
        ? options.fillColor.map(value => (value instanceof Color ? value.toHexString() : value))
        : options.fillColor instanceof Color
          ? options.fillColor.toHexString()
          : (options.fillColor ?? null)
    )
    this._direction = options.direction || "down"
    this._strokeColor = this.createVary(
      isVariableOf<string | Color | null>(options.strokeColor)
        ? options.strokeColor.map(value => (value instanceof Color ? value.toHexString() : value))
        : options.strokeColor instanceof Color
          ? options.strokeColor.toHexString()
          : (options.strokeColor ?? null)
    )
    this._lineWidth = options.lineWidth
    this._lineCap = options.lineCap
    this._lineJoin = options.lineJoin
    this._lineDash = options.lineDash
  }

  protected doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const size = state.localBounds.size
    const fill = this._fillColor.value
    const direction = this._direction

    if (this._lineCap) context.lineCap = this._lineCap
    if (this._lineJoin) context.lineJoin = this._lineJoin
    if (this._lineDash) context.setLineDash(this._lineDash)

    context.beginPath()
    if (direction === "up") {
      context.moveTo(size.width / 2, 0)
      context.lineTo(size.width, size.height)
      context.lineTo(0, size.height)
    } else if (direction === "down") {
      context.moveTo(0, 0)
      context.lineTo(size.width, 0)
      context.lineTo(size.width / 2, size.height)
    } else if (direction === "left") {
      context.moveTo(0, size.height / 2)
      context.lineTo(size.width, 0)
      context.lineTo(size.width, size.height)
    } else {
      // right
      context.moveTo(0, 0)
      context.lineTo(size.width, size.height / 2)
      context.lineTo(0, size.height)
    }
    context.closePath()

    if (fill) {
      context.fillStyle = fill
      context.fill()
    }
    const stroke = this._strokeColor.value
    if (stroke && this._lineWidth) {
      context.strokeStyle = stroke
      context.lineWidth = this._lineWidth
      context.stroke()
    }
    if (this._lineDash) context.setLineDash(this._lineDash)
  }
}
