import { ViewBox } from "./view-box"
import { RectBounds } from "../graphics/rect-bounds"
import { Point } from "../geo/point"

/**
 * What a parent hands a child to lay it out: the drawing context (for measuring), the box the child
 * may take, where it lies in scene coordinates, and the part of the scene on screen.
 */
export class LayoutContext {
  private readonly _context: CanvasRenderingContext2D
  private readonly _viewBox: ViewBox
  private readonly _offset: Point
  private readonly _screenBounds: RectBounds

  constructor(context: CanvasRenderingContext2D, viewBox: ViewBox, offset: Point, screenBounds: RectBounds) {
    this._context = context
    this._viewBox = viewBox
    this._offset = offset
    this._screenBounds = screenBounds
  }

  get context(): CanvasRenderingContext2D {
    return this._context
  }

  get viewBox(): ViewBox {
    return this._viewBox
  }

  get offset(): Point {
    return this._offset
  }

  get screenBounds(): RectBounds {
    return this._screenBounds
  }

  isVisible(bounds: RectBounds): boolean {
    return this._screenBounds.intersects(bounds.shift(this._offset))
  }

  static create(context: CanvasRenderingContext2D): LayoutContext {
    const topLeft = getTransformedPoint(context, 0, 0)
    const bottomRight = getTransformedPoint(context, context.canvas.width, context.canvas.height)
    const screenBounds = RectBounds.fromTwoPoints(Point.fromDomPoint(topLeft), Point.fromDomPoint(bottomRight))
    return new LayoutContext(context, ViewBox.max, Point.zero, screenBounds)
  }
}

function getTransformedPoint(context: CanvasRenderingContext2D, x: number, y: number) {
  const originalPoint = new DOMPoint(x, y)
  return context.getTransform().invertSelf().transformPoint(originalPoint)
}
