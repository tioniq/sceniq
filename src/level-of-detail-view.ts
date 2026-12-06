import type { Disposiq } from "@tioniq/disposiq"
import { LayoutContext } from "./layouts/layout-context"
import { type DrawState, retargetDrawState, View, type ViewOptions } from "./view"

export interface LevelOfDetailViewOptions extends ViewOptions {
  /** Always built; drawn whenever it has enough pixels, and while `high` is loading. */
  readonly low: View
  /** Built on demand as `low` approaches magnification, and dropped again when zoomed back out. */
  readonly createHigh: () => DetailedView
  /** On-screen width, in device pixels, up to which `low` is sharp enough. */
  readonly lowResolutionWidth: number
  /**
   * Caps how many detailed views are alive at once. Defaults to {@link defaultLevelOfDetailRegistry},
   * shared by every view on the page; give a scene its own to cap it separately.
   */
  readonly registry?: LevelOfDetailRegistry
}

export interface DetailedView {
  readonly view: View
  /** Whether `view` has what it needs to draw (for example, its image has loaded). */
  isReady(): boolean
}

/** `high` is built from this fraction of `lowResolutionWidth`, so it is usually ready once needed. */
const PRELOAD_FRACTION = 0.75
/** `high` is released below this fraction of `lowResolutionWidth`. */
const RELEASE_FRACTION = 0.5
/** A view drawn this recently is on screen and is never released to make room for another. */
const IN_USE_MS = 500

/**
 * The live detailed views of the {@link LevelOfDetailView}s that share it, capped at `capacity`: past
 * it, the least recently drawn are released, except those drawn in the last half second (on screen).
 */
export class LevelOfDetailRegistry {
  /** @internal Least recently drawn first. */
  readonly live: LevelOfDetailView[] = []

  constructor(readonly capacity: number = 32) {}

  /** How many detailed views are alive now. */
  get size(): number {
    return this.live.length
  }

  /** Releases every detailed view, for example under memory pressure. */
  releaseAll(): void {
    for (const view of this.live.slice()) {
      view.releaseHigh()
    }
  }
}

/** The registry level-of-detail views use unless given another. */
export const defaultLevelOfDetailRegistry: LevelOfDetailRegistry = /* @__PURE__ */ new LevelOfDetailRegistry(32)

/**
 * Draws a cheap `low` view and swaps in a detailed `high` view only while it is on screen at a
 * size `low` cannot resolve. Layout and hit-testing always follow `low`, so both must have the
 * same bounds.
 */
export class LevelOfDetailView extends View {
  private readonly _low: View
  private readonly _createHigh: () => DetailedView
  private readonly _lowResolutionWidth: number
  private _high: DetailedView | null = null
  private _highSubscription: Disposiq | null = null
  private readonly _registry: LevelOfDetailRegistry
  /** @internal */
  _lastDrawTime = 0

  constructor(options: LevelOfDetailViewOptions) {
    super(options)
    this._registry = options.registry ?? defaultLevelOfDetailRegistry
    this._low = options.low
    this._createHigh = options.createHigh
    this._lowResolutionWidth = options.lowResolutionWidth
    this.registerEvent(this._low.onChanged)
  }

  getDrawState(context: LayoutContext): DrawState | null {
    const low = this._low.getDrawState(context)
    // Parents draw `state.view`, so the state must name this view for `draw` below to run.
    return low && retargetDrawState(low, this)
  }

  draw(context: CanvasRenderingContext2D, state: DrawState): void {
    const transform = context.getTransform()
    const pixelWidth = state.localBounds.width * Math.hypot(transform.a, transform.b)
    if (pixelWidth > this._lowResolutionWidth * PRELOAD_FRACTION) {
      const high = this._acquireHigh()
      if (high.isReady()) {
        // Measuring also prepares `high`, so it is ready to draw by the time it is needed.
        const highState = high.view.getDrawState(
          new LayoutContext(context, state.measuredBox, state.globalOffset, state.screenBounds),
        )
        if (highState && pixelWidth > this._lowResolutionWidth) {
          high.view.draw(context, highState)
          return
        }
      }
    } else if (this._high && pixelWidth < this._lowResolutionWidth * RELEASE_FRACTION) {
      this.releaseHigh()
    }
    this._low.draw(context, retargetDrawState(state, this._low))
  }

  releaseHigh(): void {
    const live = this._registry.live
    const index = live.indexOf(this)
    if (index >= 0) {
      live.splice(index, 1)
    }
    this._highSubscription?.dispose()
    this._highSubscription = null
    this._high = null
  }

  protected override handleUnsubscribed(): void {
    super.handleUnsubscribed()
    this.releaseHigh()
  }

  private _acquireHigh(): DetailedView {
    const now = performance.now()
    this._lastDrawTime = now
    const registry = this._registry
    const live = registry.live
    const index = live.indexOf(this)
    if (index >= 0) {
      live.splice(index, 1)
    }
    live.push(this)
    while (live.length > registry.capacity && now - live[0]._lastDrawTime > IN_USE_MS) {
      live[0].releaseHigh()
    }
    if (!this._high) {
      this._high = this._createHigh()
      this._highSubscription = this.registerTempEvent(this._high.view.onChanged)
    }
    return this._high
  }
}
