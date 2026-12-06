import type { IVary, Var, VarOrVal } from "@tioniq/eventiq"
import type { LayoutContext } from "./layouts/layout-context"
import { type DrawState, retargetDrawState, View, type ViewOptions } from "./view"

export interface BlurredViewOptions extends ViewOptions {
  readonly child: View
  readonly radius: VarOrVal<number>
}

/** Draws its child through a blur filter of `radius` CSS pixels. */
export class BlurredView extends View {
  private readonly _view: View
  private readonly _radius: IVary<number>

  constructor(options: BlurredViewOptions) {
    super(options)
    this._radius = this.createVary(options.radius)
    this._view = options.child
    if (!this._view) {
      throw new Error("Child view is required")
    }
    this.registerEvent(this._view.onChanged)
  }

  get radius(): Var<number> {
    return this._radius
  }

  set radius(value: number) {
    this._radius.value = value
  }

  getDrawState(context: LayoutContext): DrawState | null {
    const state = this._view.getDrawState(context)
    return state && retargetDrawState(state, this)
  }

  draw(context: CanvasRenderingContext2D, state: DrawState): void {
    const childState = retargetDrawState(state, this._view)
    const radius = this._radius.value
    if (radius === 0) {
      this._view.draw(context, childState)
      return
    }
    const previousFilter = context.filter
    context.filter = `blur(${radius}px)`
    this._view.draw(context, childState)
    context.filter = previousFilter
  }
}
