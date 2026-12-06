import type { Drawable, ShouldDrawContext } from "./drawable"
import { EventDispatcher, type EventObserver, isVariableOf, type VarOrVal } from "@tioniq/eventiq"
import { clearCanvas } from "./render-utils"
import { DisposableAction, DisposableStore, type Disposiq, type IDisposable } from "@tioniq/disposiq"
import type { PointerActionEvent } from "./input/pointer-action-event"
import { layoutEpoch } from "./layout-epoch"
import { beginPaint, endPaint } from "./paint-scope"
import type { LayerDrawState, SurfaceDrawState } from "./scene"
import type { Surface } from "./surface"
import { LayoutContext } from "./layouts/layout-context"
import { type DrawState, View } from "./view"
import type { RectBounds } from "./graphics/rect-bounds"

export interface LayerOptions {
  /**
   * Skips laying out a view that has not changed since its last layout and lies well off screen,
   * instead of laying out every view on every frame. For layers of views placed in scene
   * coordinates whose bounds do not depend on the camera (zoom-dependent sizes come through
   * variables, which mark the view changed).
   */
  readonly skipOffscreenLayout?: boolean
  /**
   * Whether the layer paints through an offscreen bitmap of its own, which the surface copies in and
   * reuses while nothing in the layer changed:
   *
   * - `"auto"` (default): through its bitmap, except while it repaints frame after frame (a pan, a
   *   zoom, an animation): then it paints straight into the surface, since a bitmap that changes every
   *   frame is never reused and copying it costs a full-size image per frame. Its bitmap is painted
   *   again on the next frame the surface redraws without it changing.
   * - `"always"`: always through its bitmap. For a layer whose views erase or blend with what they are
   *   drawn over (`globalCompositeOperation`, `clearRect`): into the surface those would act on the
   *   layers below too.
   * - `"never"`: straight into the surface, painting again every time the surface redraws, whichever
   *   layer changed. For a cheap layer, it saves the copy on every frame.
   */
  readonly bitmap?: LayerBitmapMode
  /**
   * A rectangle of the surface, in CSS pixels from its top-left, outside which the layer neither
   * paints nor takes pointer input: the body under a fixed header, a panel's inside. Null or absent:
   * the whole surface. A variable is followed. Combine it with the surface's layer option `scroll`
   * (see {@link CreateLayerOptions.scroll}) for a scrolled region.
   */
  readonly clip?: VarOrVal<RectBounds | null>
}

/** How a layer reaches its surface; see {@link LayerOptions.bitmap}. */
export type LayerBitmapMode = "auto" | "always" | "never"

/** Views this far beyond the screen, as a fraction of its larger side, are still laid out. */
const OFFSCREEN_MARGIN = 0.25
/** A view is laid out again once the zoom has changed by this factor since its last layout. */
const LAYOUT_SCALE_TOLERANCE = 1.5

export { relayoutAllViews } from "./layout-epoch"

type PaintComponent = {
  readonly subscriptions: DisposableStore
  order: number
  dirty: boolean
  drewLastFrame: boolean
  /** Bumped on every change of the drawable; unlike `dirty`, never cleared by a paint. */
  changes: number
} & (
  | {
      readonly drawable: Drawable
      isView: false
    }
  | {
      readonly drawable: View
      isView: true
      state?: DrawState | null
      /** Where the view's leaves lay at its last layout, in scene coordinates; null when unknown. */
      extent?: RectBounds | null
      /** `changes` when its last layout started: a change during or after it means the layout is stale. */
      laidOutChanges?: number
      /** `layoutEpoch` at its last layout. */
      laidOutEpoch?: number
      /** Canvas pixels per scene unit at its last layout. */
      layoutScale?: number
      /** Not laid out this frame: unchanged and off screen. `state` is from its last layout. */
      skipped?: boolean
    }
)

/**
 * An ordered list of views and drawables painted into one offscreen bitmap of a {@link Surface}.
 * The layer repaints completely when any component changed, a component's visibility changed, or the
 * camera moved; otherwise the surface reuses its last bitmap. While it repaints frame after frame it
 * paints straight into the surface instead (see {@link LayerOptions.bitmap}).
 */
export class Layer implements IDisposable {
  private readonly _canvas: Surface
  private readonly _components: PaintComponent[] = []
  /** The components by what they paint, so removing one does not search the list. */
  private readonly _byItem = new Map<Drawable | View, PaintComponent>()
  private readonly _onInvalidate = new EventDispatcher<void>()
  private _previousTransform: DOMMatrix | null = null
  private readonly _skipOffscreenLayout: boolean
  private _disposed = false
  /** `layoutEpoch()` when the layer last painted: a newer epoch means its layouts may be stale. */
  private _paintedEpoch = -1
  /** Something changed since the last frame: the layer must lay out and check its components. */
  private _changed = true
  /** A component's order changed: the list is sorted again before it is next walked. */
  private _unsorted = false
  private readonly _bitmapMode: LayerBitmapMode
  /** The bitmap shows the layer as it is now; false after the layer painted straight into the surface. */
  private _bitmapValid = false
  /** Nothing is drawn in the bitmap: it needs no clearing, and the surface does not copy it in. */
  private _bitmapBlank = true
  /** The layer had to paint again the last time the surface drew it. */
  private _repaintedLastTime = false
  private readonly _clip: VarOrVal<RectBounds | null> | undefined

  constructor(
    canvas: Surface,
    private readonly context: CanvasRenderingContext2D,
    private readonly _name: string,
    options?: LayerOptions
  ) {
    this._canvas = canvas
    this._skipOffscreenLayout = options?.skipOffscreenLayout ?? false
    this._bitmapMode = options?.bitmap ?? "auto"
    this._clip = options?.clip
  }

  /** The rectangle the layer is clipped to, in the surface's CSS pixels; null when it is not clipped. */
  get clip(): RectBounds | null {
    const clip = this._clip
    return (isVariableOf<RectBounds | null>(clip) ? clip.value : clip) ?? null
  }

  get name(): string {
    return this._name
  }

  get onInvalidate(): EventObserver<void> {
    return this._onInvalidate
  }

  /** The surface this layer belongs to. */
  get surface(): Surface {
    return this._canvas
  }

  /** Adds a component; the same as {@link addComponent}. */
  add(item: Drawable | View, order?: VarOrVal<number>): Disposiq {
    return this.addComponent(item, order)
  }

  addComponent(item: Drawable | View, order?: VarOrVal<number>): Disposiq {
    this._throwIfDisposed()
    this._addComponent(item, order)
    this._invalidate()
    return new DisposableAction(() => {
      this.removeComponent(item)
    })
  }

  /** Adds many components; disposing the result removes them all in one pass. */
  addComponents(items: (Drawable | View)[], order?: VarOrVal<number>): Disposiq {
    this._throwIfDisposed()
    for (const component of items) {
      this._addComponent(component, order)
    }
    this._invalidate()
    return new DisposableAction(() => this.removeComponents(items))
  }

  removeComponent(item: Drawable | View): void {
    const component = this._byItem.get(item)
    if (component === undefined) {
      return
    }
    this._byItem.delete(item)
    const index = this._components.indexOf(component)
    if (index >= 0) {
      this._components.splice(index, 1)
    }
    component.subscriptions.dispose()
    this.invalidateForce()
  }

  /** Removes many components in one pass over the list, with one invalidation. */
  removeComponents(items: Iterable<Drawable | View>): void {
    const removed = new Set<PaintComponent>()
    for (const item of items) {
      const component = this._byItem.get(item)
      if (component !== undefined) {
        this._byItem.delete(item)
        removed.add(component)
      }
    }
    if (removed.size === 0) {
      return
    }
    let kept = 0
    const components = this._components
    for (let i = 0; i < components.length; i++) {
      const component = components[i]
      if (!removed.has(component)) {
        components[kept++] = component
      }
    }
    components.length = kept
    for (const component of removed) {
      component.subscriptions.dispose()
    }
    this.invalidateForce()
  }

  /** Whether {@link dispose} was called. */
  get disposed(): boolean {
    return this._disposed
  }

  /**
   * Removes the layer from its surface, detaches every component (views stop following their
   * variables and their `onMounted` cleanups run) and releases the layer's bitmap. A surface disposes
   * its layers when it is disposed or when {@link Surface.removeLayer} removes one.
   */
  dispose(): void {
    if (this._disposed) {
      return
    }
    this._disposed = true
    this._canvas.removeLayer(this)
    const components = this._components.splice(0)
    this._byItem.clear()
    for (const component of components) {
      component.subscriptions.dispose()
    }
    this._previousTransform = null
    this._bitmapValid = false
    const canvas = this.context.canvas
    canvas.width = 0
    canvas.height = 0
  }

  private _throwIfDisposed(): void {
    if (this._disposed) {
      throw new Error(`Layer ${this._name} is disposed`)
    }
  }

  invalidateForce(): void {
    this._previousTransform = null
    this._invalidate()
  }

  private _invalidate(): void {
    this._changed = true
    this._onInvalidate.dispatch()
  }

  /**
   * @internal Called by the surface each frame, in layer order: puts the layer into `target`, the
   * surface's bitmap, by copying its own bitmap in or by painting straight into it.
   */
  draw(canvasDrawState: SurfaceDrawState, target: CanvasRenderingContext2D): void {
    const startTime = performance.now()
    this._sortIfNeeded()
    const layerDrawState: LayerDrawState = {
      layer: this,
      time: 0,
      checkTime: 0,
      type: "draw",
      totalComponents: this._components.length,
      drewComponents: 0,
    }
    canvasDrawState.layerDrawStates.push(layerDrawState)
    const context = this.context
    const currentTransform = context.getTransform().translate()
    beginPaint()
    try {
      // Nothing changed, the camera did not move and fonts did not load: the layer is not even laid out.
      const unchanged =
        !this._changed &&
        this._previousTransform != null &&
        isTransformsEqual(this._previousTransform, currentTransform) &&
        this._paintedEpoch === layoutEpoch()
      let repaint = false
      if (!unchanged) {
        this._changed = false
        repaint = this._layout(currentTransform)
      }
      layerDrawState.checkTime = performance.now() - startTime
      const repaintedLastTime = this._repaintedLastTime
      this._repaintedLastTime = repaint
      if (repaint) {
        this._paintedEpoch = layoutEpoch()
      }
      const mode = this._bitmapMode
      if (mode === "never" || (mode === "auto" && repaint && repaintedLastTime)) {
        // Painting the bitmap only to copy it once costs a full-size image: paint where it ends up.
        this._bitmapValid = false
        target.save()
        target.setTransform(context.getTransform())
        try {
          layerDrawState.drewComponents = this._paint(target)
        } finally {
          target.restore()
        }
      } else {
        if (repaint || !this._bitmapValid) {
          if (!this._bitmapBlank) {
            clearCanvas(context)
          }
          const drew = this._paint(context)
          layerDrawState.drewComponents = drew
          this._bitmapBlank = drew === 0
          this._bitmapValid = true
        } else {
          layerDrawState.type = "skip"
        }
        if (!this._bitmapBlank) {
          target.drawImage(context.canvas, 0, 0)
        }
      }
    } finally {
      endPaint()
    }
    layerDrawState.time = performance.now() - startTime
  }

  /** Lays the components out; returns whether the layer has to paint again. */
  private _layout(currentTransform: DOMMatrix): boolean {
    const context = this.context
    const drawables = this._components
    const layoutContext = LayoutContext.create(context)
    const shouldDrawContext: ShouldDrawContext = {
      context: context,
      visibleBounds: layoutContext.screenBounds,
    }

    // The area outside which an unchanged view keeps its last layout, and the zoom it is judged at.
    let layoutArea: RectBounds | null = null
    let scale = 0
    if (this._skipOffscreenLayout) {
      const screen = layoutContext.screenBounds
      const margin = Math.max(screen.width, screen.height) * OFFSCREEN_MARGIN
      layoutArea = screen.withPadding(margin)
      scale = screen.width > 0 ? context.canvas.width / screen.width : 0
    }

    let shouldDraw = false
    for (let i = 0; i < drawables.length; i++) {
      const component = drawables[i]
      if (component.isView) {
        if (layoutArea && canSkipLayout(component, layoutArea, scale)) {
          component.skipped = true
          if (component.drewLastFrame) {
            shouldDraw = true
          }
          continue
        }
        const changesBeforeLayout = component.changes
        let componentState: DrawState | null
        try {
          componentState = component.drawable.getDrawState(layoutContext)
        } catch (error) {
          // A view whose layout throws is left out of this frame; the others are laid out as usual.
          componentState = null
          this._reportError(error)
        }
        const shouldDrawComponent = componentState?.visibleInScreen === true
        component.state = componentState
        component.skipped = false
        if (layoutArea) {
          // Unchanged since its last layout, at the same zoom and fonts: the layout, and with it the
          // extent, is the same, so a pan does not rebuild it for every view on screen.
          const sameLayout =
            component.extent !== undefined &&
            changesBeforeLayout === component.laidOutChanges &&
            scale === component.layoutScale &&
            component.laidOutEpoch === layoutEpoch()
          if (!sameLayout) {
            component.extent = componentState ? stateExtent(componentState) : null
          }
          component.layoutScale = scale
          component.laidOutChanges = changesBeforeLayout
          component.laidOutEpoch = layoutEpoch()
        }
        if (component.dirty || component.drewLastFrame !== shouldDrawComponent) {
          shouldDraw = true
        }
        continue
      }
      if (shouldDraw) {
        continue
      }
      if (component.dirty) {
        shouldDraw = true
        continue
      }
      if (component.drewLastFrame !== this._canDraw(component.drawable, shouldDrawContext)) {
        shouldDraw = true
      }
    }
    if (!shouldDraw) {
      shouldDraw =
        this._previousTransform == undefined ||
        !isTransformsEqual(this._previousTransform, currentTransform) ||
        this._paintedEpoch !== layoutEpoch()
    }
    this._previousTransform = currentTransform
    return shouldDraw
  }

  /**
   * Paints the components laid out last into `context`, which has the layer's transform; returns how
   * many drew.
   */
  private _paint(context: CanvasRenderingContext2D): number {
    const drawables = this._components
    const shouldDrawContext: ShouldDrawContext = {
      context: this.context,
      visibleBounds: LayoutContext.create(this.context).screenBounds,
    }
    // Every view puts the transform back after itself, but each translate-and-back rounds in the
    // canvas's single-precision transform; over the frames of an animation that adds up to a visible
    // drift (pictures no longer pixel-aligned). The frame starts and ends on the same transform.
    const frameTransform = context.getTransform()
    const clip = this.clip
    if (clip) {
      if (clip.width <= 0 || clip.height <= 0) {
        for (const component of drawables) {
          component.dirty = false
          component.drewLastFrame = false
        }
        return 0
      }
      const dpr = this._canvas.dpr.value
      context.save()
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.beginPath()
      context.rect(clip.x, clip.y, clip.width, clip.height)
      context.clip()
      context.setTransform(frameTransform)
    }
    try {
      return this._paintComponents(context, frameTransform, shouldDrawContext)
    } finally {
      if (clip) {
        context.restore()
      }
    }
  }

  private _paintComponents(
    context: CanvasRenderingContext2D,
    frameTransform: DOMMatrix,
    shouldDrawContext: ShouldDrawContext
  ): number {
    const drawables = this._components
    let drewCount = 0
    for (let i = 0; i < drawables.length; i++) {
      const component = drawables[i]
      component.dirty = false
      try {
        if (component.isView) {
          const state = component.state
          if (component.skipped || state == null || !state.visibleInScreen) {
            component.drewLastFrame = false
            continue
          }
          component.drewLastFrame = true
          component.drawable.draw(context, state)
          drewCount++
          continue
        }
        if (!this._canDraw(component.drawable, shouldDrawContext)) {
          component.drewLastFrame = false
          continue
        }
        component.drewLastFrame = true
        component.drawable.draw(context)
        drewCount++
      } catch (error) {
        // A component that throws mid-draw skipped putting the context back: the next one starts clean.
        context.setTransform(frameTransform)
        context.globalAlpha = 1
        this._reportError(error)
      }
    }
    context.setTransform(frameTransform)
    return drewCount
  }

  private _sortIfNeeded(): void {
    if (this._unsorted) {
      this._unsorted = false
      this._components.sort((a, b) => a.order - b.order)
    }
  }

  private _canDraw(drawable: Drawable, context: ShouldDrawContext): boolean {
    try {
      return drawable.canDraw(context)
    } catch (error) {
      this._reportError(error)
      return false
    }
  }

  private _reportError(error: unknown): void {
    this._canvas.scheduler.reportError(error)
  }

  /** @internal Called by the surface with pointer input. */
  handleMouseAction(action: PointerActionEvent): boolean {
    const clip = this.clip
    if (clip && action.type !== "leave") {
      const dpr = this._canvas.dpr.value
      const x = action.viewportPosition.x / dpr
      const y = action.viewportPosition.y / dpr
      if (x < clip.x || y < clip.y || x >= clip.x + clip.width || y >= clip.y + clip.height) {
        return false
      }
    }
    this._sortIfNeeded()
    // A handler may add or remove components (a hover change disposing overlays), so walk a snapshot.
    const components = this._components.slice()
    for (let i = components.length - 1; i >= 0; i--) {
      const component = components[i]
      if (component.subscriptions.disposed) {
        continue
      }
      if (component.isView) {
        if (component.state) {
          if (component.drawable.handleMouseAction(action, component.state)) {
            return true
          }
        }
        continue
      }
      if (component.drawable.handleMouseAction(action)) {
        return true
      }
    }
    return false
  }

  private _addComponent(component: Drawable | View, order?: VarOrVal<number>): PaintComponent {
    let paintComponent: PaintComponent
    if (component instanceof View) {
      paintComponent = {
        drawable: component,
        order: 0,
        dirty: true,
        drewLastFrame: false,
        changes: 0,
        subscriptions: new DisposableStore(),
        isView: true,
      }
    } else {
      paintComponent = {
        drawable: component,
        order: 0,
        dirty: true,
        drewLastFrame: false,
        changes: 0,
        subscriptions: new DisposableStore(),
        isView: false,
      }
    }
    if (isVariableOf<number>(order)) {
      paintComponent.subscriptions.addOne(
        order.subscribeSilent(order => {
          paintComponent.order = order
          paintComponent.dirty = true
          // Many orders often change together (a selection lifting a few hundred items): one sort, later.
          this._unsorted = true
          this._invalidate()
        })
      )
      paintComponent.order = order.value
    } else if (typeof order === "number") {
      paintComponent.order = order
    }
    // The same item added again replaces its earlier entry, as removing by item always assumed.
    const previous = this._byItem.get(component)
    if (previous !== undefined) {
      this.removeComponent(component)
    }
    this._byItem.set(component, paintComponent)
    this._sortIfNeeded()
    insertByOrder(this._components, paintComponent)
    component.onChanged
      .subscribe(() => {
        paintComponent.changes++
        this._changed = true
        if (paintComponent.dirty) {
          return
        }
        paintComponent.dirty = true
        this._invalidate()
      })
      .disposeWith(paintComponent.subscriptions)
    return paintComponent
  }
}

/** Inserts after every component of equal order, matching what a stable sort after `push` gives. */
function insertByOrder(components: PaintComponent[], component: PaintComponent): void {
  let low = 0
  let high = components.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (components[mid].order <= component.order) {
      low = mid + 1
    } else {
      high = mid
    }
  }
  components.splice(low, 0, component)
}

function isTransformsEqual(a: DOMMatrix, b: DOMMatrix) {
  return a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d && a.e === b.e && a.f === b.f
}

/** Whether a view can keep its last layout this frame: unchanged, at about the same zoom, and well off screen. */
function canSkipLayout(
  component: {
    dirty: boolean
    changes: number
    state?: DrawState | null
    extent?: RectBounds | null
    layoutScale?: number
    laidOutChanges?: number
    laidOutEpoch?: number
  },
  layoutArea: RectBounds,
  scale: number
): boolean {
  const extent = component.extent
  if (component.dirty || component.state == null || extent == null) {
    return false
  }
  if (component.changes !== component.laidOutChanges || component.laidOutEpoch !== layoutEpoch()) {
    return false
  }
  const lastScale = component.layoutScale ?? 0
  if (!(lastScale > 0 && scale > 0)) {
    return false
  }
  const ratio = lastScale > scale ? lastScale / scale : scale / lastScale
  if (ratio >= LAYOUT_SCALE_TOLERANCE) {
    return false
  }
  return !layoutArea.intersects(extent)
}

/**
 * Where a state's views lie in scene coordinates: the union of its leaves, which is what a layout's
 * visibility goes by. Null when unbounded, so such a view is always laid out.
 */
function stateExtent(state: DrawState): RectBounds | null {
  const children = state.children
  let extent: RectBounds
  if (!children || children.length === 0) {
    extent = state.localBounds.shift(state.globalOffset)
  } else {
    let union = stateExtent(children[0])
    if (union == null) {
      return null
    }
    for (let i = 1; i < children.length; i++) {
      const child = stateExtent(children[i])
      if (child == null) {
        return null
      }
      union = union.union(child)
    }
    extent = union
  }
  return Number.isFinite(extent.x) &&
    Number.isFinite(extent.y) &&
    Number.isFinite(extent.width) &&
    Number.isFinite(extent.height)
    ? extent
    : null
}
