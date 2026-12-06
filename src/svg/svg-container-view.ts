import { type DrawState, View } from "../view"
import type { Vary } from "@tioniq/eventiq"
import { Point } from "../geo/point"
import { Size } from "../geo/size"
import type { ViewBox } from "../layouts/view-box"
import { RectBounds } from "../graphics/rect-bounds"

export interface SvgContainerParams {
  size?: number
  x?: number
  y?: number
  color?: string
}

export interface SvgContainerDefaultData {
  lineWidth?: number
  lineCap?: CanvasLineCap
  lineJoin?: CanvasLineJoin
  size: number
}

export class SvgContainerView extends View {
  private readonly _defaultData: SvgContainerDefaultData
  private readonly _renderer: (context: CanvasRenderingContext2D) => void
  private readonly _svgScale: Vary<number>
  private readonly _color: Vary<string | null>

  constructor(
    defaultData: SvgContainerDefaultData,
    renderer: (context: CanvasRenderingContext2D) => void,
    params?: SvgContainerParams
  ) {
    super({
      location: new Point(params?.x ?? 0, params?.y ?? 0),
    })
    this._defaultData = defaultData
    this._renderer = renderer
    const size = params?.size
    this._svgScale = this.createVar(size == undefined ? 1 : size / defaultData.size)
    this._color = this.createVar(params?.color ?? null)
  }

  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    const scale = this._svgScale.value
    const size = this._defaultData.size * scale
    const width = measuredBox.getRealWidth(size)
    const height = measuredBox.getRealHeight(size)
    return RectBounds.fromSize(new Size(width, height))
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    const scale = this._svgScale.value
    const color = this._color.value

    if (this._defaultData.lineWidth) {
      context.lineWidth = this._defaultData.lineWidth
    }
    if (this._defaultData.lineCap) {
      context.lineCap = this._defaultData.lineCap
    }
    if (this._defaultData.lineJoin) {
      context.lineJoin = this._defaultData.lineJoin
    }
    // Scaled back by setting the transform: undoing it with 1/scale leaves rounding that adds up.
    const saved = context.getTransform()
    context.scale(scale, scale)
    if (color) {
      context.fillStyle = context.strokeStyle = color
    }
    this._renderer(context)
    context.setTransform(saved)
  }
}
