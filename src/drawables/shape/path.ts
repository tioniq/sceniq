import { isVariableOf, type IVary, type Var, type VarOrVal } from "@tioniq/eventiq"
import { Color } from "../../color/color"
import { canvasPixelRatio } from "../../device/canvas-ratio"
import {
  distanceToPolylines,
  flattenPath,
  type PathCommand,
  pathEnd,
  pathStart,
  polylinesBounds,
  tracePath,
} from "../../geo/path"
import { Point } from "../../geo/point"
import type { RectBounds } from "../../graphics/rect-bounds"
import type { PointerActionEvent } from "../../input/pointer-action-event"
import type { LayoutContext } from "../../layouts/layout-context"
import type { ViewBox } from "../../layouts/view-box"
import { type DrawState, type HitTestContext, View, type ViewOptions } from "../../view"

export interface ArrowHead {
  /** Length of the head along the path. Default 10 (in the same units as the line width). */
  readonly size?: number
  /** Half the opening angle, in radians. Default π/7. */
  readonly angle?: number
  /** A filled triangle (default) or two open strokes. */
  readonly filled?: boolean
}

export interface PathViewOptions extends ViewOptions {
  /** The path, in the view's own coordinates (offset by `location`). See {@link polylinePath}, {@link cubicPath}. */
  readonly path: VarOrVal<ReadonlyArray<PathCommand>>
  readonly strokeColor?: VarOrVal<string | Color | null>
  /** Fills the path's closed area too. */
  readonly fillColor?: VarOrVal<string | Color | null>
  /** Stroke width. Default 1. */
  readonly lineWidth?: VarOrVal<number>
  /** A dash pattern, as for `setLineDash`; null or empty for a solid line. */
  readonly lineDash?: VarOrVal<ReadonlyArray<number> | null>
  readonly lineDashOffset?: VarOrVal<number>
  readonly lineCap?: CanvasLineCap
  readonly lineJoin?: CanvasLineJoin
  /**
   * Keeps the line width, dashes and arrowheads the same size on screen whatever the zoom: they are
   * then in CSS pixels instead of view units. Default false.
   */
  readonly constantScreenWidth?: boolean
  /** An arrowhead where the path starts; `true` for the default head. */
  readonly startArrow?: VarOrVal<ArrowHead | boolean | null>
  /** An arrowhead where the path ends; `true` for the default head. */
  readonly endArrow?: VarOrVal<ArrowHead | boolean | null>
  /**
   * How far from the stroke's edge a pointer still hits it, in CSS pixels. Default 4. Hit testing
   * measures the distance to the curve, so thin lines are easy to hover and click.
   */
  readonly hitTolerance?: number
}

const DEFAULT_ARROW_SIZE = 10
const DEFAULT_ARROW_ANGLE = Math.PI / 7

/**
 * A stroked (and optionally filled) path: polylines and quadratic or cubic Bézier curves, with
 * optional arrowheads and dashes. Its pointer hit area follows the stroke, not the bounding box.
 * SVG path data becomes a path through {@link parsePathData}.
 *
 * Off screen it costs next to nothing: its bounds come from the path flattened once per path value,
 * a view outside the screen is not drawn, and on a layer with `skipOffscreenLayout` it is not even
 * laid out. On screen the canvas strokes, and dashes, the whole path, the parts beyond the screen too,
 * so a very long dashed curve seen close up costs in proportion to its full length at that zoom.
 */
export class PathView extends View {
  private readonly _path: IVary<ReadonlyArray<PathCommand>>
  private readonly _strokeColor: IVary<string | null>
  private readonly _fillColor: IVary<string | null>
  private readonly _lineWidth: IVary<number>
  private readonly _lineDash: IVary<ReadonlyArray<number> | null>
  private readonly _lineDashOffset: IVary<number>
  private readonly _startArrow: IVary<ArrowHead | boolean | null>
  private readonly _endArrow: IVary<ArrowHead | boolean | null>
  private readonly _lineCap: CanvasLineCap | undefined
  private readonly _lineJoin: CanvasLineJoin | undefined
  private readonly _constantScreenWidth: boolean
  private readonly _hitTolerance: number
  private _flattened: { path: ReadonlyArray<PathCommand>; polylines: Point[][]; bounds: RectBounds } | null = null
  /** World units per CSS pixel at the last layout, for sizes kept constant on screen. */
  private _unitsPerPixel = 1

  constructor(options: PathViewOptions) {
    super(options)
    this._path = this.createVary(options.path)
    this._strokeColor = this.createVary(colorOption(options.strokeColor ?? "#000"))
    this._fillColor = this.createVary(colorOption(options.fillColor ?? null))
    this._lineWidth = this.createVary(options.lineWidth ?? 1)
    this._lineDash = this.createVary(options.lineDash ?? null)
    this._lineDashOffset = this.createVary(options.lineDashOffset ?? 0)
    this._startArrow = this.createVary(options.startArrow ?? null)
    this._endArrow = this.createVary(options.endArrow ?? null)
    this._lineCap = options.lineCap
    this._lineJoin = options.lineJoin
    this._constantScreenWidth = options.constantScreenWidth ?? false
    this._hitTolerance = options.hitTolerance ?? 4
  }

  get path(): Var<ReadonlyArray<PathCommand>> {
    return this._path
  }

  set path(value: ReadonlyArray<PathCommand>) {
    this._path.value = value
  }

  get strokeColor(): Var<string | null> {
    return this._strokeColor
  }

  set strokeColor(value: string | Color | null) {
    this._strokeColor.value = value instanceof Color ? value.toHexString() : value
  }

  get lineWidth(): Var<number> {
    return this._lineWidth
  }

  set lineWidth(value: number) {
    this._lineWidth.value = value
  }

  /** The flattened centre line of the path, as polylines (curves split into straight pieces). */
  get polylines(): ReadonlyArray<ReadonlyArray<Point>> {
    return this._flatten().polylines
  }

  /** Whether `point` (in the view's own coordinates) is within the stroke plus `tolerance` units. */
  isPointOnStroke(point: Point, tolerance = 0): boolean {
    const halfWidth = this._effectiveLineWidth() / 2
    return distanceToPolylines(point, this._flatten().polylines) <= halfWidth + tolerance
  }

  override getDrawState(context: LayoutContext): DrawState | null {
    if (this._constantScreenWidth) {
      this._unitsPerPixel = unitsPerCssPixel(context.context)
    }
    return super.getDrawState(context)
  }

  protected override doGetDrawBounds(_measuredBox: ViewBox): RectBounds {
    const { bounds } = this._flatten()
    const lineWidth = this._effectiveLineWidth()
    const arrow = Math.max(this._arrowSize(this._startArrow.value), this._arrowSize(this._endArrow.value))
    return bounds.withPadding(Math.max(lineWidth / 2, arrow))
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    const path = this._path.value
    if (path.length === 0) {
      return
    }
    const strokeColor = this._strokeColor.value
    const fillColor = this._fillColor.value
    if (this._constantScreenWidth) {
      this._unitsPerPixel = unitsPerCssPixel(context)
    }
    const lineWidth = this._effectiveLineWidth()
    context.save()
    context.beginPath()
    tracePath(context, path)
    if (fillColor) {
      context.fillStyle = fillColor
      context.fill()
    }
    if (strokeColor && lineWidth > 0) {
      context.strokeStyle = strokeColor
      context.lineWidth = lineWidth
      if (this._lineCap) {
        context.lineCap = this._lineCap
      }
      if (this._lineJoin) {
        context.lineJoin = this._lineJoin
      }
      const dash = this._lineDash.value
      if (dash && dash.length > 0) {
        const scale = this._constantScreenWidth ? this._unitsPerPixel : 1
        context.setLineDash(dash.map(d => d * scale))
        context.lineDashOffset = this._lineDashOffset.value * scale
      }
      context.stroke()
      context.setLineDash([])
      const start = this._startArrow.value
      const end = this._endArrow.value
      if (start) {
        const s = pathStart(path)
        if (s) {
          this._drawArrow(context, s.point, s.direction, start, strokeColor, lineWidth)
        }
      }
      if (end) {
        const e = pathEnd(path)
        if (e) {
          this._drawArrow(context, e.point, e.direction, end, strokeColor, lineWidth)
        }
      }
    }
    context.restore()
  }

  protected override hitSlop(action: PointerActionEvent): number {
    return this._hitTolerance * unitsPerCssPixel(action.context)
  }

  protected override hitTest(context: HitTestContext): boolean {
    const location = this.location.value
    const point = context.position.subtract(location)
    // The tolerance is in CSS pixels on screen; the layer's transform says how many units that is.
    const tolerance = this._hitTolerance * unitsPerCssPixel(context.context)
    return this.isPointOnStroke(point, tolerance)
  }

  private _drawArrow(
    context: CanvasRenderingContext2D,
    tip: Point,
    direction: Point,
    head: ArrowHead | true,
    color: string,
    lineWidth: number,
  ): void {
    const size = this._arrowSize(head)
    const angle = (head === true ? undefined : head.angle) ?? DEFAULT_ARROW_ANGLE
    const filled = (head === true ? undefined : head.filled) ?? true
    const back = Math.atan2(-direction.y, -direction.x)
    const left = new Point(tip.x + size * Math.cos(back + angle), tip.y + size * Math.sin(back + angle))
    const right = new Point(tip.x + size * Math.cos(back - angle), tip.y + size * Math.sin(back - angle))
    context.beginPath()
    context.moveTo(left.x, left.y)
    context.lineTo(tip.x, tip.y)
    context.lineTo(right.x, right.y)
    if (filled) {
      context.closePath()
      context.fillStyle = color
      context.fill()
    } else {
      context.lineWidth = lineWidth
      context.stroke()
    }
  }

  private _arrowSize(head: ArrowHead | boolean | null): number {
    if (!head) {
      return 0
    }
    const size = (head === true ? undefined : head.size) ?? DEFAULT_ARROW_SIZE
    return this._constantScreenWidth ? size * this._unitsPerPixel : size
  }

  private _effectiveLineWidth(): number {
    const width = this._lineWidth.value
    return this._constantScreenWidth ? width * this._unitsPerPixel : width
  }

  private _flatten(): { polylines: Point[][]; bounds: RectBounds } {
    const path = this._path.value
    if (this._flattened?.path !== path) {
      const polylines = flattenPath(path)
      this._flattened = { path, polylines, bounds: polylinesBounds(polylines) }
    }
    return this._flattened
  }
}

/** The same class as {@link PathView}, for those who look for curves. */
export const CurveView: typeof PathView = PathView
export type CurveView = PathView
export type CurveViewOptions = PathViewOptions

/**
 * View units per CSS pixel in `context`: the inverse of its transform's scale, which includes the
 * device pixel ratio of the canvas (its surface's, so an export at a larger scale keeps the proportions).
 */
function unitsPerCssPixel(context: CanvasRenderingContext2D): number {
  const transform = context.getTransform()
  const scale = Math.hypot(transform.a, transform.b)
  return scale > 0 ? canvasPixelRatio(context.canvas) / scale : 1
}

function colorOption(value: VarOrVal<string | Color | null>): VarOrVal<string | null> {
  if (isVariableOf<string | Color | null>(value)) {
    return value.map(v => (v instanceof Color ? v.toHexString() : v))
  }
  return value instanceof Color ? value.toHexString() : value
}
