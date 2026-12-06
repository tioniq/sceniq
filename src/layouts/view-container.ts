import { type DrawState, View, type ViewOptions } from "../view"
import { type Drawable, DrawableContent } from "../drawable"
import type { ViewBox } from "./view-box"
import { RectBounds } from "../graphics/rect-bounds"
import { Size } from "../geo/size"
import { getMeasureContext } from "../utils/dom"

export interface ViewContainerOptions extends ViewOptions {
  content: Drawable | DrawableContent
}

/** Wraps a {@link Drawable} or {@link DrawableContent} so a layout can place it. */
export class ViewContainer extends View {
  private readonly _content: Drawable | DrawableContent

  constructor(options: ViewContainerOptions) {
    super(options)
    this._content = options.content
    this.registerEvent(this._content.onChanged)
  }

  override doGetDrawBounds(_viewBox: ViewBox): RectBounds {
    if (this._content instanceof DrawableContent) {
      return RectBounds.fromSize(this._content.size ?? Size.zero)
    }
    const context = getMeasureContext() as CanvasRenderingContext2D | null
    return (context && this._content.getVisibleBounds(context)) ?? RectBounds.zero
  }

  protected doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    this._content.draw(context)
  }
}
