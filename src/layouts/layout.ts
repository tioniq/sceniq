import { type DrawState, DrawStateImpl, type HitTestContext, updateOptions, View, type ViewOptions } from "../view"
import { DisposableAction, DisposableStore, type Disposiq, emptyDisposable, type IDisposable } from "@tioniq/disposiq"
import type { PointerActionEvent } from "../input/pointer-action-event"
import { LayoutContext } from "./layout-context"
import { ViewBox } from "./view-box"
import { Size } from "../geo/size"
import { type Indent, IndentImpl } from "../indent/indent"
import { clamp } from "../utils/math"
import { RectBounds } from "../graphics/rect-bounds"
import { Point } from "../geo/point"
import { type EventObserver, type IVary, LazyEventDispatcher, type Var, type VarOrVal } from "@tioniq/eventiq"

export interface SymmetricIndent {
  horizontal: number
  vertical: number
}

export type IndentOptions = number | Partial<Indent> | Partial<SymmetricIndent>

export type Padding = IndentOptions

export type Align = "start" | "center" | "end"

export interface LayoutOptions extends ViewOptions {
  children?: View[]
  padding?: Padding
  background?: View | null
  verticalAlign?: VarOrVal<Align>
  horizontalAlign?: VarOrVal<Align>
  clickable?: VarOrVal<boolean>
  interceptMotionEvents?: VarOrVal<boolean>
}

/**
 * A view that holds other views. The base layout stacks its children at its own origin (plus their
 * locations and its padding), sizes itself to the largest of them, and aligns them with
 * `horizontalAlign` and `verticalAlign` when it is larger. A `background` view is laid out at the size
 * of the content box (inside the padding) and drawn first.
 *
 * Children are drawn in the order given, and hit-tested from the last to the first, in the layout's
 * own scale and rotation. A layout takes the pointer itself only when `clickable` is true. See
 * {@link LinearLayout} for rows and columns.
 */
export class Layout extends View {
  protected readonly _children: View[]
  protected readonly _padding: IndentImpl
  protected readonly _verticalAlign: IVary<Align>
  protected readonly _horizontalAlign: IVary<Align>
  protected readonly _clickable: IVary<boolean>
  protected readonly _interceptMotionEvents: IVary<boolean>
  protected _background: View | null
  /** The children given to the constructor, followed while the layout is visible; see {@link changesWhileVisible}. */
  private readonly _initialChildren: Set<View>
  /** What follows each child added later, disposed when it is removed. */
  private readonly _childSubscriptions = new Map<View, IDisposable>()

  constructor(options?: LayoutOptions) {
    super(
      updateOptions(options, _opts => ({
        // hittable: opts.hittable ?? false
      }))
    )
    if (typeof options === "object") {
      if (Array.isArray(options.children)) {
        this._children = options.children.slice().reverse()
        this._initialChildren = new Set(this._children)
        this.registerEvent(changesWhileVisible(this.visible, this._initialChildren))
      } else {
        this._children = []
        this._initialChildren = new Set()
      }
      this._padding = IndentImpl.determine(options.padding)
      this._background = options.background ?? null
      if (this._background != null) {
        this._backgroundSubscription = this.registerTempEvent(this._background.onChanged)
      }
      this._verticalAlign = this.createVary(options.verticalAlign ?? "start")
      this._horizontalAlign = this.createVary(options.horizontalAlign ?? "start")
      this._clickable = this.createVary(options.clickable ?? false)
      this._interceptMotionEvents = this.createVary(options.interceptMotionEvents ?? false)
    } else {
      this._children = []
      this._initialChildren = new Set()
      this._padding = IndentImpl.all(0)
      this._background = null
      this._verticalAlign = this.createVary("start")
      this._horizontalAlign = this.createVary("start")
      this._clickable = this.createVary(false)
      this._interceptMotionEvents = this.createVary(false)
    }
  }

  private _backgroundSubscription: IDisposable | null = null

  set background(value: View | null) {
    if (this._background === value) {
      return
    }
    this._background = value
    this._backgroundSubscription?.dispose()
    if (value != null) {
      this._backgroundSubscription = this.registerTempEvent(value.onChanged)
    }
    this.invalidate()
  }

  get background(): View | null {
    return this._background
  }

  get padding(): Indent {
    return this._padding
  }

  get verticalAlign(): Var<Align> {
    return this._verticalAlign
  }

  set verticalAlign(value: Align) {
    this._verticalAlign.value = value
  }

  get horizontalAlign(): Var<Align> {
    return this._horizontalAlign
  }

  set horizontalAlign(value: Align) {
    this._horizontalAlign.value = value
  }

  addChild(child: View): Disposiq {
    this._children.unshift(child)
    this._followChild(child)
    this.invalidate()
    return new DisposableAction(() => this.removeChild(child))
  }

  /** Removes a child, and with it everything this layout subscribed to on its behalf. */
  removeChild(child: View): void {
    this._childSubscriptions.get(child)?.dispose()
    this._childSubscriptions.delete(child)
    this._initialChildren.delete(child)
    const index = this._children.indexOf(child)
    if (index >= 0) {
      this._children.splice(index, 1)
      this.invalidate()
    }
  }

  private _followChild(child: View): void {
    this._childSubscriptions.get(child)?.dispose()
    this._childSubscriptions.set(child, this.registerTempEvent(child.onChanged))
  }

  addChildren(children: View[]): Disposiq {
    this._children.unshift(...children)
    return this._followChildren(children)
  }

  addChildrenToBegin(children: View[]): Disposiq {
    for (let i = children.length - 1; i >= 0; i--) {
      this._children.push(children[i])
    }
    return this._followChildren(children)
  }

  private _followChildren(children: View[]): Disposiq {
    for (const child of children) {
      this._followChild(child)
    }
    this.invalidate()
    return new DisposableAction(() => {
      for (const child of children) {
        this._childSubscriptions.get(child)?.dispose()
        this._childSubscriptions.delete(child)
        const index = this._children.indexOf(child)
        if (index >= 0) {
          this._children.splice(index, 1)
        }
      }
      this.invalidate()
    })
  }

  getDrawState(context: LayoutContext): DrawState | null {
    if (!this.visible.value) {
      return null
    }
    const measuredBox = this.viewBox.value.constrainBy(context.viewBox)
    const children = this._children
    if (children.length === 0 && this._background == null) {
      return new DrawStateImpl(
        this,
        context.offset.add(this.location.value),
        RectBounds.fromSize(measuredBox.getRealSize(Size.zero)),
        measuredBox,
        false,
        context.screenBounds
      )
    }
    let width = 0
    let height = 0
    const padding = this._padding.copy()
    const boxForChildren = measuredBox.cut(padding.horizontal, padding.vertical)
    const paddingOffset = new Point(padding.left, padding.top)
    const offsetForChildren = this.location.value.add(paddingOffset).add(context.offset)
    const childContext = new LayoutContext(context.context, boxForChildren, offsetForChildren, context.screenBounds)
    const childrenState: DrawState[] = []
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]
      const childState = child.getDrawState(childContext)
      if (!childState) {
        continue
      }
      const size = childState.localBounds.size
      width = Math.max(width, size.width)
      height = Math.max(height, size.height)
      childrenState.push(childState)
    }
    const horizontalAlign = this._horizontalAlign.value
    const verticalAlign = this._verticalAlign.value
    const { fullBoxSize, contentBoxSize } = calcBoxSizes(
      measuredBox,
      horizontalAlign,
      verticalAlign,
      padding,
      width,
      height
    )

    const childrenOffsets: Point[] = []
    if (fullBoxSize.width == Infinity || horizontalAlign === "start") {
      for (let i = 0; i < childrenState.length; i++) {
        childrenOffsets.push(new Point(paddingOffset.x, 0))
      }
    } else if (horizontalAlign === "center") {
      for (let i = 0; i < childrenState.length; i++) {
        const xOffset = contentBoxSize.width / 2 - childrenState[i].localBounds.width / 2
        childrenOffsets.push(new Point(paddingOffset.x + xOffset, 0))
        childrenState[i] = childrenState[i].shiftGlobal(new Point(xOffset, 0))
      }
    } else if (horizontalAlign === "end") {
      for (let i = 0; i < childrenState.length; i++) {
        const xOffset = contentBoxSize.width - childrenState[i].localBounds.width
        childrenOffsets.push(new Point(paddingOffset.x + xOffset, 0))
        childrenState[i] = childrenState[i].shiftGlobal(new Point(xOffset, 0))
      }
    }

    if (fullBoxSize.height == Infinity || verticalAlign === "start") {
      for (let i = 0; i < childrenState.length; i++) {
        childrenOffsets[i] = childrenOffsets[i].shift(0, paddingOffset.y)
      }
    } else if (verticalAlign === "center") {
      for (let i = 0; i < childrenState.length; i++) {
        const yOffset = contentBoxSize.height / 2 - childrenState[i].localBounds.height / 2
        childrenOffsets[i] = childrenOffsets[i].shift(0, paddingOffset.y + yOffset)
        childrenState[i] = childrenState[i].shiftGlobal(new Point(0, yOffset))
      }
    } else if (verticalAlign === "end") {
      for (let i = 0; i < childrenState.length; i++) {
        const yOffset = contentBoxSize.height - childrenState[i].localBounds.height
        childrenOffsets[i] = childrenOffsets[i].shift(0, paddingOffset.y + yOffset)
        childrenState[i] = childrenState[i].shiftGlobal(new Point(0, yOffset))
      }
    }
    this.addBackgroundChildState(contentBoxSize, context, paddingOffset, childrenState, childrenOffsets)
    const visibleInScreen = isAnyChildVisible(childrenState)
    return new DrawStateImpl(
      this,
      context.offset.add(this.location.value),
      RectBounds.fromSize(fullBoxSize),
      measuredBox,
      visibleInScreen,
      context.screenBounds,
      childrenState,
      childrenOffsets
    )
  }

  protected addBackgroundChildState(
    contentBoxSize: Size,
    context: LayoutContext,
    paddingOffset: Point,
    childrenState: DrawState[],
    childrenOffsets: Point[]
  ): void {
    const background = this._background
    if (background == null || !background.visible.value) {
      return
    }
    const backgroundBox = ViewBox.strictSize(contentBoxSize).constrainBy(background.viewBox.value)
    const offset = this.location.value.add(context.offset.add(paddingOffset))
    const backgroundLayoutContext = new LayoutContext(context.context, backgroundBox, offset, context.screenBounds)
    const backgroundState = background.getDrawState(backgroundLayoutContext)
    if (!backgroundState) {
      return
    }
    childrenState.unshift(backgroundState)
    childrenOffsets.unshift(paddingOffset)
  }

  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    const { maxHeight, maxWidth, minHeight, minWidth } = measuredBox
    const children = this._children
    if (children.length === 0) {
      return RectBounds.fromSize(measuredBox.getRealSize(Size.zero))
    }
    let width = 0
    let height = 0
    const boxForChildren = measuredBox.cut(this._padding.horizontal, this._padding.vertical)
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]
      if (!child.visible.value) {
        continue
      }
      const childMeasuredBox = child.viewBox.value.constrainBy(boxForChildren)
      const childBounds = child.getDrawBounds(childMeasuredBox)
      const size = childBounds.size
      width = Math.max(width, size.width)
      height = Math.max(height, size.height)
    }
    return RectBounds.fromSize(new Size(clamp(width, minWidth, maxWidth), clamp(height, minHeight, maxHeight)))
  }

  protected doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const children = state.children
    const offsets = state.childrenOffsets
    if (children == null || children.length === 0) {
      return
    }
    if (!offsets || offsets.length === 0) {
      for (let i = 0; i < children.length; i++) {
        const childState = children[i]
        if (!childState.visibleInScreen) {
          continue
        }
        childState.view.draw(context, childState)
      }
      return
    }
    for (let i = 0; i < children.length; i++) {
      const childState = children[i]
      if (!childState.visibleInScreen) {
        continue
      }
      const offset = offsets[i]
      if (!offset || offset.isZero) {
        childState.view.draw(context, childState)
        continue
      }
      context.translate(offset.x, offset.y)
      childState.view.draw(context, childState)
      context.translate(-offset.x, -offset.y)
    }
  }

  override handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    if (this._interceptMotionEvents.value) {
      return super.handleMouseAction(action, state)
    }
    if (!this.visible.value) {
      return false
    }
    if (!this.enabled.value) {
      return false
    }
    const children = state.children
    if (!children || children.length === 0) {
      return false
    }
    // Children are drawn inside this layout's scale and rotation, so they are hit-tested in its frame.
    const parentAction = action
    action = this.toLocalAction(action, state)
    for (let i = children.length - 1; i >= 0; i--) {
      const childState = children[i]
      if (!childState.visibleInScreen) {
        continue
      }
      if (!childState.view.handleMouseAction(action, childState)) {
        continue
      }
      // The children above were tested and missed, so they let go already; those below were not
      // visited and may still be hovered or pressed.
      action = action.with({
        type: "leave",
      })
      for (let j = i - 1; j >= 0; j--) {
        const childState = children[j]
        childState.view.handleMouseAction(action, childState)
      }
      return true
    }
    return super.handleMouseAction(parentAction, state)
  }

  protected hitTest(_context: HitTestContext): boolean {
    return this._clickable.value
  }
}

export function isAnyChildVisible(childrenState: DrawState[]): boolean {
  for (let i = 0; i < childrenState.length; i++) {
    if (childrenState[i].visibleInScreen) {
      return true
    }
  }
  return false
}

export function calcBoxSizes(
  measuredBox: ViewBox,
  horizontalAlign: Align,
  verticalAlign: Align,
  padding: IndentImpl,
  calculatedContentWidth: number,
  calculatedContentHeight: number
): {
  fullBoxSize: Size
  contentBoxSize: Size
} {
  const fullBoxWidth =
    measuredBox.width === "min" || horizontalAlign === "start" || measuredBox.maxWidth === Infinity
      ? clamp(calculatedContentWidth + padding.horizontal, measuredBox.minWidth, measuredBox.maxWidth)
      : measuredBox.maxWidth
  const fullBoxHeight =
    measuredBox.height === "min" || verticalAlign === "start" || measuredBox.maxHeight === Infinity
      ? clamp(calculatedContentHeight + padding.vertical, measuredBox.minHeight, measuredBox.maxHeight)
      : measuredBox.maxHeight
  const fullBoxSize = new Size(fullBoxWidth, fullBoxHeight)
  const contentBoxSize = new Size(
    Math.max(0, fullBoxWidth - padding.horizontal),
    Math.max(0, fullBoxHeight - padding.vertical)
  )
  return {
    fullBoxSize,
    contentBoxSize,
  }
}

/**
 * Fires when any of `children` changes, subscribing to them only while `visible` is true. A hidden
 * layout draws nothing and takes no input, so its subtree stays inactive until it is shown.
 */
function changesWhileVisible(visible: Var<boolean>, children: ReadonlySet<View>): EventObserver {
  return new LazyEventDispatcher(dispatcher =>
    visible.subscribeDisposable(isVisible => {
      if (!isVisible) {
        return emptyDisposable
      }
      const subscriptions: IDisposable[] = []
      for (const child of children) {
        // A child removed meanwhile stops counting at once; its subscription goes at the next resubscribe.
        subscriptions.push(
          child.onChanged.subscribe(() => {
            if (children.has(child)) {
              dispatcher.dispatch()
            }
          }),
        )
      }
      return DisposableStore.from(subscriptions)
    }),
  )
}
