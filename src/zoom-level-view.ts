import type { LayoutContext } from "./layouts/layout-context"
import { type DrawState, View, type ViewOptions } from "./view"
import type { PointerActionEvent } from "./input/pointer-action-event"

/** Of the view options, `visible` and `onMounted` apply; the view shown keeps its own location and look. */
export interface ZoomLevelViewOptions extends ViewOptions {
  /** Laid out and drawn while `referenceWidth` is large enough on screen. */
  readonly detailed: View
  /** Laid out and drawn instead of `detailed` when zoomed out; must have the same bounds. */
  readonly simplified: View
  /** Width, in view units, whose on-screen size picks the level. */
  readonly referenceWidth: number
  /** Device-pixel width of `referenceWidth` below which `simplified` is used. */
  readonly simplifiedBelow: number
}

/** `detailed` comes back only above this multiple of `simplifiedBelow`, so the level does not flicker at the edge. */
const DETAILED_ABOVE_FACTOR = 1.25

/** The level picked last, per reference width and threshold. */
export type ZoomLevels = Map<string, boolean>

const sharedLevels = /* @__PURE__ */ new WeakMap<object, ZoomLevels>()

/**
 * Makes the zoom-level views drawn into `target` (a layer's canvas) share their picks with every
 * other target given the same `levels`, such as the layers of one scene canvas. A view laid out
 * again after a while off screen then takes the level its neighbours went through, rather than the
 * one it last had itself.
 */
export function shareZoomLevels(target: object, levels: ZoomLevels): void {
  sharedLevels.set(target, levels)
}

function levelsOf(target: object): ZoomLevels {
  let levels = sharedLevels.get(target)
  if (!levels) {
    levels = new Map()
    sharedLevels.set(target, levels)
  }
  return levels
}

/**
 * Picks one of two views by zoom. Only the picked view is measured, drawn and hit-tested: this
 * view returns the picked child's draw state as its own, so the other subtree costs nothing per
 * frame. Both stay subscribed, so switching needs no reload. The pick, with its hysteresis, is kept
 * per canvas (see {@link shareZoomLevels}), so views of the same size always agree.
 */
export class ZoomLevelView extends View {
  private readonly _detailed: View
  private readonly _simplified: View
  private readonly _referenceWidth: number
  private readonly _simplifiedBelow: number
  private readonly _levelKey: string
  private _isSimplified = false

  constructor(options: ZoomLevelViewOptions) {
    super(options)
    this._detailed = options.detailed
    this._simplified = options.simplified
    this._referenceWidth = options.referenceWidth
    this._simplifiedBelow = options.simplifiedBelow
    this._levelKey = `${options.referenceWidth}|${options.simplifiedBelow}`
    this.registerEvent(this._detailed.onChanged)
    this.registerEvent(this._simplified.onChanged)
  }

  get isSimplified(): boolean {
    return this._isSimplified
  }

  getDrawState(context: LayoutContext): DrawState | null {
    if (!this.visible.value) {
      return null
    }
    // Canvas pixels per view unit; cheaper than reading the transform for every view on every frame.
    const scale = context.context.canvas.width / context.screenBounds.width
    const pixelWidth = this._referenceWidth * scale
    const levels = levelsOf(context.context.canvas)
    let simplified = levels.get(this._levelKey) ?? false
    if (simplified) {
      if (pixelWidth > this._simplifiedBelow * DETAILED_ABOVE_FACTOR) {
        simplified = false
      }
    } else if (pixelWidth < this._simplifiedBelow) {
      simplified = true
    }
    levels.set(this._levelKey, simplified)
    this._isSimplified = simplified
    return (simplified ? this._simplified : this._detailed).getDrawState(context)
  }

  // A Layer draws and hit-tests the component it holds rather than `state.view`, so both are forwarded.
  draw(context: CanvasRenderingContext2D, state: DrawState): void {
    state.view.draw(context, state)
  }

  override handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    return state.view.handleMouseAction(action, state)
  }
}
