import { createCanvasElement } from "./utils/dom"
import { RectBounds } from "./graphics/rect-bounds"
import { DisposableStore } from "@tioniq/disposiq"
import { createVar, EventDispatcher, type EventObserver, isVariableOf, LazyEventDispatcher, type Var, type VarOrVal, type Vary } from "@tioniq/eventiq"
import type { Size } from "./geo/size"
import type { PointerActionEvent } from "./input/pointer-action-event"

/**
 * A plain painter for a {@link Layer}: draws in the layer's coordinates and has no layout. Lighter
 * than a {@link View}; use it for backgrounds, grids and other things that need no bounds, layout or
 * input. Call {@link invalidate} when it must be drawn again.
 */
export abstract class Drawable {
  private readonly _onChanged = new EventDispatcher()

  get onChanged(): EventObserver {
    return this._onChanged
  }

  canDraw(_context: ShouldDrawContext): boolean {
    return true
  }

  getVisibleBounds(_context: CanvasRenderingContext2D): RectBounds | null {
    return null
  }

  abstract draw(context: CanvasRenderingContext2D): void

  toCached(size?: Size): Drawable {
    return createCache(this, size)
  }

  /** This drawable drawn through a blur filter. A variable radius is followed only while the result is drawn. */
  toBlurred(radius: VarOrVal<number>): Drawable {
    return new BlurredDrawable(this, radius)
  }

  handleMouseAction(_action: PointerActionEvent): boolean {
    return false
  }

  protected invalidate(): void {
    this._onChanged.dispatch()
  }
}

export interface ShouldDrawContext {
  readonly context: CanvasRenderingContext2D
  readonly visibleBounds: RectBounds
}

export abstract class DrawableContent {
  private readonly _onChanged = new EventDispatcher()

  get onChanged(): EventObserver {
    return this._onChanged
  }

  abstract get size(): Size | null

  abstract draw(context: CanvasRenderingContext2D): void

  protected invalidate(): void {
    this._onChanged.dispatch()
  }
}

class CanvasDrawable extends Drawable {
  private readonly _canvas: HTMLCanvasElement
  private readonly _bounds: RectBounds

  constructor(canvas: HTMLCanvasElement, bounds: RectBounds) {
    super()
    this._canvas = canvas
    this._bounds = bounds
  }

  getVisibleBounds(): RectBounds | null {
    return this._bounds
  }

  draw(context: CanvasRenderingContext2D): void {
    const bounds = this._bounds
    context.drawImage(this._canvas, bounds.x, bounds.y, bounds.width, bounds.height)
  }
}

function createCache(original: Drawable, sizeParam?: Size): Drawable {
  const canvas = createCanvasElement()
  const context = canvas.getContext("2d")
  if (!context) {
    console.error("Cannot cache drawable without a 2D canvas context")
    return original
  }
  if (sizeParam) {
    canvas.width = sizeParam.width
    canvas.height = sizeParam.height
  }
  const bounds = original.getVisibleBounds(context)
  if (!bounds) {
    if (!sizeParam) {
      console.error("Cannot cache drawable without visible bounds")
      return original
    }
    original.draw(context)
    return new CanvasDrawable(canvas, new RectBounds(0, 0, sizeParam.width, sizeParam.height))
  }
  const size = sizeParam || bounds.size
  if (!sizeParam) {
    canvas.width = size.width
    canvas.height = size.height
  }
  const scaleX = size.width / bounds.width
  const scaleY = size.height / bounds.height
  context.scale(scaleX, scaleY)
  context.translate(-bounds.x, -bounds.y)
  original.draw(context)
  return new CanvasDrawable(canvas, bounds)
}

class BlurredDrawable extends Drawable {
  private readonly _drawable: Drawable
  private readonly _radius: Vary<number>
  private readonly _source: Var<number> | null
  private readonly _changes: LazyEventDispatcher

  constructor(drawable: Drawable, radius: VarOrVal<number>) {
    super()
    this._drawable = drawable
    this._source = isVariableOf<number>(radius) ? radius : null
    this._radius = createVar(isVariableOf<number>(radius) ? radius.value : radius)
    // Subscribes to the radius source and the inner drawable only while someone listens, so a
    // blurred drawable that is no longer drawn holds no subscription and can be collected.
    this._changes = new LazyEventDispatcher(dispatcher => {
      const store = new DisposableStore()
      const source = this._source
      if (source) {
        store.add(source.subscribe(value => (this._radius.value = value)))
      }
      store.add(this._radius.subscribeSilent(() => dispatcher.dispatch()))
      store.add(this._drawable.onChanged.subscribe(() => dispatcher.dispatch()))
      return store
    })
  }

  override get onChanged(): EventObserver {
    return this._changes
  }

  get radius(): Var<number> {
    return this._radius
  }

  set radius(value: number) {
    this._radius.value = value
  }

  getVisibleBounds(context: CanvasRenderingContext2D): RectBounds | null {
    return this._drawable.getVisibleBounds(context)
  }

  draw(context: CanvasRenderingContext2D): void {
    const radius = this._source ? this._source.value : this._radius.value
    if (radius === 0) {
      this._drawable.draw(context)
      return
    }
    const previousFilter = context.filter
    context.filter = `blur(${radius}px)`
    this._drawable.draw(context)
    context.filter = previousFilter
  }
}
