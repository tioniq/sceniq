import type { Point } from "../../geo/point"
import { Color } from "../../color/color"
import { type DrawState, View, type ViewOptions } from "../../view"
import { type IVary, type Var, type VarOrVal, type Vary, isVariableOf } from "@tioniq/eventiq"
import type { ViewBox } from "../../layouts/view-box"
import { RectBounds } from "../../graphics/rect-bounds"

export interface LineViewOptions extends ViewOptions {
  readonly from: VarOrVal<Point>
  readonly to: VarOrVal<Point>
  readonly width?: number
  readonly color?: VarOrVal<string | Color | null>
  readonly cap?: CanvasLineCap | null
}

/** A straight line from `from` to `to`, both of which may be variables. See {@link PathView} for curves. */
export class LineView extends View {
  private readonly _color: IVary<string | null>
  private readonly _width: Vary<number>
  private readonly _cap: Vary<CanvasLineCap | null>
  private readonly _from: IVary<Point>
  private readonly _to: IVary<Point>

  constructor(options: LineViewOptions) {
    super(options)
    this._color = this.createVary(
      isVariableOf<string | Color | null>(options.color)
        ? options.color.map(v => (v instanceof Color ? v.toHexString() : v))
        : options.color instanceof Color
          ? options.color.toHexString()
          : (options.color ?? null)
    )
    this._width = this.createVar(options.width ?? 1)
    this._cap = this.createVar(options.cap ?? null)
    this._from = this.createVary(options.from, true)
    this._to = this.createVary(options.to, true)
  }

  get from(): Var<Point> {
    return this._from
  }

  set from(value: Point) {
    this._from.value = value
  }

  get to(): Var<Point> {
    return this._to
  }

  set to(value: Point) {
    this._to.value = value
  }

  get color(): Var<string | null> {
    return this._color
  }

  set color(value: Color | string | null) {
    this._color.value = value instanceof Color ? value.toHexString() : value
  }

  get width(): Var<number> {
    return this._width
  }

  set width(value: number) {
    this._width.value = value
  }

  get cap(): Var<CanvasLineCap | null> {
    return this._cap
  }

  set cap(value: CanvasLineCap | null) {
    this._cap.value = value
  }

  protected override doGetDrawBounds(_measuredBox: ViewBox): RectBounds {
    return RectBounds.fromTwoPoints(this._from.value, this._to.value).withPadding(this._width.value / 2)
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    const color = this._color.value
    const width = this._width.value
    const cap = this._cap.value
    const from = this._from.value
    const to = this._to.value

    context.beginPath()
    context.moveTo(from.x, from.y)
    context.lineTo(to.x, to.y)
    if (color) {
      context.strokeStyle = color
    }
    context.lineWidth = width
    if (cap) {
      context.lineCap = cap
    }
    context.stroke()
    context.closePath()
  }
}
