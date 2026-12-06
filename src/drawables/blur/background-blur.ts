import { type DrawState, View, type ViewOptions } from "../../view"
import { FuncVar, type Var, type Vary } from "@tioniq/eventiq"
import type { Point } from "../../geo/point"
import type { Size } from "../../geo/size"
import type { Surface } from "../../surface"
import { RectBounds } from "../../graphics/rect-bounds"
import type { ViewBox } from "../../layouts/view-box"

export interface BackgroundBlurOptions extends ViewOptions {
  readonly size: Size
  readonly sourceContext: CanvasRenderingContext2D
  readonly cameraPosition: Var<Point>
  readonly cameraZoom: Var<number>
  readonly dpr: Var<number>
  readonly radius?: number
}

export class BackgroundBlur extends View {
  private readonly _sourceContext: CanvasRenderingContext2D
  private readonly _cameraPosition: Var<Point>
  private readonly _cameraZoom: Var<number>
  private readonly _radius: Vary<number>
  private readonly _dpr: Var<number>

  constructor(options: BackgroundBlurOptions) {
    super(options)
    this._sourceContext = options.sourceContext
    this._cameraPosition = this.registerVar(options.cameraPosition)
    this._cameraZoom = this.registerVar(options.cameraZoom)
    this._dpr = this.registerVar(options.dpr)
    this._radius = this.createVar(options.radius || 0)
  }

  get radius(): number {
    return this._radius.value
  }

  set radius(value: number) {
    this._radius.value = value
  }

  protected doGetDrawBounds(viewBox: ViewBox): RectBounds {
    return RectBounds.fromSize(viewBox.getRealSize())
  }

  protected doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const radius = this._radius.value | 0
    if (radius <= 0) {
      return
    }
    const position = this._cameraPosition.value
    const zoom = this._cameraZoom.value
    const location = this.location.value
    const dpr = this._dpr.value
    const size = state.localBounds.size.scale(zoom).scale(dpr).round()
    const point = location.subtract(position).multiply(zoom).multiply(dpr)
    const bounds = new RectBounds(point.x, point.y, size.width, size.height)
    if (bounds.size.isZero) {
      return
    }
    const oldFilter = context.filter
    context.filter = `blur(${radius}px)`
    const localBounds = state.localBounds
    context.drawImage(
      this._sourceContext.canvas,
      bounds.left,
      bounds.top,
      bounds.width,
      bounds.height,
      localBounds.left,
      localBounds.top,
      localBounds.width,
      localBounds.height
    )
    context.filter = oldFilter
  }

  /** A blur of what `canvas` shows behind the view. It follows the camera only while it is in a layer. */
  static fromCanvas(canvas: Surface, size: Size, radius: number = 0): BackgroundBlur {
    const camera = canvas.camera
    const position = new FuncVar<Point>(
      vary =>
        camera.onMatrixChanged.subscribe(() => {
          vary.value = camera.getCurrentPan()
        }),
      () => camera.getCurrentPan(),
      (p1, p2) => p1.equals(p2),
    )
    return new BackgroundBlur({
      sourceContext: canvas.context,
      size: size,
      cameraPosition: position,
      cameraZoom: canvas.camera.currentZoom,
      dpr: canvas.camera.dpr,
      radius: radius,
    })
  }
}
