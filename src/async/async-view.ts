import { type DrawState, retargetDrawState, View, type ViewOptions } from "../view"
import { emptyDisposable, type IDisposable } from "@tioniq/disposiq"
import type { ViewBox } from "../layouts/view-box"
import type { RectBounds } from "../graphics/rect-bounds"
import type { LayoutContext } from "../layouts/layout-context"
import type { PointerActionEvent } from "../input/pointer-action-event"

export interface AsyncViewOptions extends ViewOptions {
  view: Promise<View>
  placeholder?: View
}

/**
 * Shows a placeholder until a promised view arrives, then that view. It stands in for them: the view
 * shown is laid out, drawn and hit-tested as if it were in the AsyncView's place, with its own location,
 * size and transform. Of the AsyncView's own options only `visible` and `alpha` apply.
 */
export class AsyncView extends View {
  private _view: View | null = null
  /** The view the last layout was made for; a state from another view is not handed to the new one. */
  private _laidOut: View | null = null

  constructor(options: AsyncViewOptions) {
    super(options)
    const placeholder = options.placeholder
    let placeholderSubscription: IDisposable
    if (placeholder) {
      this._view = placeholder
      placeholderSubscription = this.registerTempEvent(placeholder.onChanged)
    } else {
      placeholderSubscription = emptyDisposable
    }
    const view = options.view
    view
      .then(view => {
        placeholderSubscription.dispose()
        this._view = view
        this.registerEvent(view.onChanged)
        this.invalidate()
      })
      .catch(error => {
        console.warn("AsyncView failed to load view", error)
      })
  }

  /** The view shown now: the placeholder, the loaded view, or null. */
  get current(): View | null {
    return this._view
  }

  override getDrawState(context: LayoutContext): DrawState | null {
    const view = this._view
    this._laidOut = view
    if (!view) {
      return super.getDrawState(context)
    }
    if (!this.visible.value) {
      return null
    }
    const state = view.getDrawState(context)
    return state && retargetDrawState(state, this)
  }

  protected override doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    return this._view ? this._view.getDrawBounds(measuredBox) : super.doGetDrawBounds(measuredBox)
  }

  override draw(context: CanvasRenderingContext2D, state: DrawState): void {
    const view = this._view
    if (!view || view !== this._laidOut || !this.visible.value) {
      return
    }
    const alpha = this.alpha.value
    if (alpha === 0) {
      return
    }
    const childState = retargetDrawState(state, view)
    if (alpha === 1) {
      view.draw(context, childState)
      return
    }
    const globalAlpha = context.globalAlpha
    context.globalAlpha = globalAlpha * alpha
    view.draw(context, childState)
    context.globalAlpha = globalAlpha
  }

  override handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    const view = this._view
    if (!view || view !== this._laidOut || !this.visible.value || !this.enabled.value) {
      return false
    }
    return view.handleMouseAction(action, retargetDrawState(state, view))
  }
}
