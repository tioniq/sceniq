import { type DrawState, View, type ViewOptions } from "../../view"
import type { Vary } from "@tioniq/eventiq"

export interface StrokeRectangleViewOptions extends ViewOptions {
  readonly color?: string
  readonly lineWidth?: number
}

/** The outline of its box. */
export class StrokeRectangleView extends View {
  private readonly _color: Vary<string | null>
  private readonly _lineWidth: Vary<number | null>

  constructor(options: StrokeRectangleViewOptions) {
    super(options)
    this._color = this.createVar(options.color ?? null)
    this._lineWidth = this.createVar(options.lineWidth ?? null)
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const color = this._color.value
    const lineWidth = this._lineWidth.value
    const size = state.localBounds.size
    if (color) {
      context.strokeStyle = color
    }
    if (lineWidth) {
      context.lineWidth = lineWidth
    }
    context.strokeRect(0, 0, size.width, size.height)
  }
}
