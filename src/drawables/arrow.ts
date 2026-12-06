import { drawArrow } from "../arrow"
import { type DrawState, View, type ViewOptions } from "../view"
import type { Point } from "../geo/point"
import type { Var, Vary } from "@tioniq/eventiq"
import type { ViewBox } from "../layouts/view-box"
import { RectBounds } from "../graphics/rect-bounds"

export interface ArrowViewOptions extends ViewOptions {
  from: Point
  to: Point
  color?: string
  lineWidth?: number
}

export class ArrowView extends View {
  private readonly _from: Vary<Point>
  private readonly _to: Vary<Point>
  private readonly _color: Vary<string | null>
  private readonly _lineWidth: Vary<number | null>

  constructor(options: ArrowViewOptions) {
    super()
    this._from = this.createVar(options.from, true)
    this._to = this.createVar(options.to, true)
    this._color = this.createVar(options.color ?? null)
    this._lineWidth = this.createVar(options.lineWidth ?? null)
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

  protected doGetDrawBounds(_viewBox: ViewBox): RectBounds {
    const from = this._from.value
    const to = this._to.value
    return RectBounds.fromTwoPoints(from, to)
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    const from = this._from.value
    const to = this._to.value
    const color = this._color.value
    const lineWidth = this._lineWidth.value
    drawArrow(context, from.x, from.y, to.x, to.y, lineWidth, color)
  }
}
