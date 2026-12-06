import { type DrawState, View, type ViewOptions } from "../../view"
import { Color } from "../../color/color"
import { isVariableOf, type IVary, type VarOrVal } from "@tioniq/eventiq"

export interface HexagonViewOptions extends ViewOptions {
  readonly fillColor?: VarOrVal<string | Color | null>
  readonly strokeColor?: VarOrVal<string | Color | null>
  readonly lineWidth?: number
  readonly lineJoin?: CanvasLineJoin
  readonly lineCap?: CanvasLineCap
  readonly lineDash?: number[]
  readonly cornerRadius?: number
  readonly orientation?: "flat" | "pointy"
}

/** A regular hexagon filling its box, flat- or pointy-topped, with optional rounded corners. */
export class HexagonView extends View {
  private readonly _fillColor: IVary<string | null>
  private readonly _strokeColor: IVary<string | null>
  private readonly _lineWidth?: number
  private readonly _lineJoin?: CanvasLineJoin
  private readonly _lineCap?: CanvasLineCap
  private readonly _lineDash?: number[]
  private readonly _cornerRadius: number
  private readonly _orientation: "flat" | "pointy"

  constructor(options: HexagonViewOptions) {
    super(options)
    this._fillColor = this.createVary(
      isVariableOf<string | Color | null>(options.fillColor)
        ? options.fillColor.map(v => (v instanceof Color ? v.toHexString() : v))
        : options.fillColor instanceof Color
          ? options.fillColor.toHexString()
          : (options.fillColor ?? null)
    )
    this._strokeColor = this.createVary(
      isVariableOf<string | Color | null>(options.strokeColor)
        ? options.strokeColor.map(v => (v instanceof Color ? v.toHexString() : v))
        : options.strokeColor instanceof Color
          ? options.strokeColor.toHexString()
          : (options.strokeColor ?? null)
    )
    this._lineWidth = options.lineWidth
    this._lineJoin = options.lineJoin
    this._lineCap = options.lineCap
    this._lineDash = options.lineDash
    this._cornerRadius = Math.max(0, options.cornerRadius ?? 2)
    this._orientation = options.orientation ?? "flat"
  }

  protected doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const { size } = state.localBounds
    const fill = this._fillColor.value
    const stroke = this._strokeColor.value
    const corner = this._cornerRadius

    if (this._lineCap) context.lineCap = this._lineCap
    if (this._lineJoin) context.lineJoin = this._lineJoin
    if (this._lineDash) context.setLineDash(this._lineDash)

    const w = size.width
    const h = size.height
    const isFlatTop = this._orientation === "flat"

    const s = isFlatTop ? w / 4 : h / 4
    const r = Math.max(0, Math.min(corner, s))

    const vertices: { x: number; y: number }[] = isFlatTop
      ? [
          { x: s, y: 0 },
          { x: w - s, y: 0 },
          { x: w, y: h / 2 },
          { x: w - s, y: h },
          { x: s, y: h },
          { x: 0, y: h / 2 },
        ]
      : [
          { x: w / 2, y: 0 },
          { x: w, y: s },
          { x: w, y: h - s },
          { x: w / 2, y: h },
          { x: 0, y: h - s },
          { x: 0, y: s },
        ]

    const subPoint = (from: { x: number; y: number }, to: { x: number; y: number }, d: number) => {
      const vx = to.x - from.x
      const vy = to.y - from.y
      const len = Math.hypot(vx, vy) || 1
      const ux = vx / len
      const uy = vy / len
      return { x: to.x - ux * d, y: to.y - uy * d }
    }

    context.beginPath()
    const pLast = vertices[5]
    const p0 = vertices[0]
    const start = subPoint(pLast, p0, r)
    context.moveTo(start.x, start.y)
    for (let i = 0; i < 6; i++) {
      const curr = vertices[i]
      const next = vertices[(i + 1) % 6]
      context.arcTo(curr.x, curr.y, next.x, next.y, r)
    }
    context.closePath()

    if (fill) {
      context.fillStyle = fill
      context.fill()
    }
    if (stroke && this._lineWidth) {
      context.strokeStyle = stroke
      context.lineWidth = this._lineWidth
      context.stroke()
    }
    if (this._lineDash) context.setLineDash(this._lineDash)
  }
}
