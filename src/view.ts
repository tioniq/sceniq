import { Point } from "./geo/point"
import { Size } from "./geo/size"
import type { PointerActionEvent } from "./input/pointer-action-event"
import type { PointerKind } from "./input/pointer-observer"
import { createVar, type EventObserver, EventSafeDispatcher, isVariableOf, type IVary, type Var, type VarOrVal, Vary } from "@tioniq/eventiq"
import { RectBounds } from "./graphics/rect-bounds"
import { ViewBox } from "./layouts/view-box"
import type { LayoutContext } from "./layouts/layout-context"
import type { DisposableLike } from "@tioniq/disposiq"
import { LiveObject, type SubscribedResult } from "./live-object"
import { isPainting } from "./paint-scope"

export interface ViewOptions {
  readonly enabled?: VarOrVal<boolean>
  readonly visible?: VarOrVal<boolean>
  readonly location?: VarOrVal<Point>
  readonly rotation?: VarOrVal<number>
  readonly scale?: VarOrVal<number>
  readonly hoverScale?: VarOrVal<number>
  readonly hoverCursor?: VarOrVal<string | null>
  readonly hittable?: VarOrVal<boolean>
  readonly alpha?: VarOrVal<number>
  readonly viewBox?: ViewBox
  readonly size?: Size
  readonly onClick?: (event: ViewClickEvent) => void
  readonly onMounted?: () => DisposableLike
}

/**
 * The base of everything a `Layer` lays out, draws and hit-tests: a rectangle with a location,
 * a size given by its {@link ViewBox}, alpha, scale and rotation, hover and press state, and click
 * events.
 *
 * Every property is an eventiq variable. Options take either a plain value or a variable; a view
 * bound to a variable follows it, and a change marks the view changed, so its layer redraws on the
 * next frame. A view subscribes to its variables only while it is in a layer (see {@link LiveObject}),
 * so a view that is no longer shown holds no subscriptions.
 *
 * Each frame a layer calls {@link getDrawState} (layout: where the view is, how big, whether it is on
 * screen), then {@link draw}. A custom view usually overrides {@link doDraw}, which draws in the view's
 * own coordinates with its location, scale, rotation and alpha already applied, and perhaps
 * {@link doGetDrawBounds} and {@link hitTest}:
 *
 * ```ts
 * class Dot extends View {
 *   protected override doDraw(context: CanvasRenderingContext2D, state: DrawState) {
 *     const { width, height } = state.localBounds
 *     context.beginPath()
 *     context.arc(width / 2, height / 2, width / 2, 0, Math.PI * 2)
 *     context.fill()
 *   }
 * }
 * layer.add(new Dot({ location: new Point(10, 10), size: new Size(8, 8) }))
 * ```
 *
 * A view object costs a few kilobytes, so tens of thousands of small shapes are better drawn by a
 * few custom views that draw many shapes each.
 */
export class View extends LiveObject {
  private readonly _onMounted: (() => DisposableLike) | null | undefined
  private readonly _onClick: EventSafeDispatcher<ViewClickEvent>
  private readonly _visible: IVary<boolean>
  private readonly _enabled: IVary<boolean>
  private readonly _hovered: Vary<boolean>
  private readonly _pressed: Vary<boolean>
  private readonly _location: IVary<Point>
  // Rarely bound properties are plain fields until one is bound to a variable or read as one: a
  // variable costs a few hundred bytes, and there may be tens of thousands of views.
  private _alphaValue = 1
  private _alphaVar: IVary<number> | null = null
  private _rotationValue = 0
  private _rotationVar: IVary<number> | null = null
  private _scaleValue = 1
  private _scaleVar: IVary<number> | null = null
  private _hoverScaleValue = 1
  private _hoverScaleVar: IVary<number> | null = null
  private _hoverCursorValue: string | null = null
  private _hoverCursorVar: IVary<string | null> | null = null
  private _hittableValue = true
  private _hittableVar: IVary<boolean> | null = null
  private readonly _viewBox: Vary<ViewBox>
  private readonly _attached: Vary<boolean> = createVar(false)
  /** Whether hover and press changes repaint the view; see {@link repaintOnPointerState}. */
  private _pointerStateRepaints = false

  constructor(options?: ViewOptions | null) {
    super()
    this._onMounted = options?.onMounted
    this._onClick = this.registerEvent(new EventSafeDispatcher<ViewClickEvent>())
    if (options?.onClick) {
      this._onClick.subscribe(options.onClick)
    }
    this._visible = this.createVary(options?.visible ?? true)
    this._enabled = this.createVary(options?.enabled ?? true)
    this._location = this.createVary(options?.location ?? Point.zero, true)
    const rotation = options?.rotation
    if (isVariableOf<number>(rotation)) this._rotationVar = this.createVary(rotation)
    else if (rotation !== undefined) this._rotationValue = rotation
    const scale = options?.scale
    if (isVariableOf<number>(scale)) this._scaleVar = this.createVary(scale)
    else if (scale !== undefined) this._scaleValue = scale
    const hoverScaleOption = options?.hoverScale
    if (isVariableOf<number>(hoverScaleOption)) this._hoverScaleVar = this.createVary(hoverScaleOption)
    else if (hoverScaleOption !== undefined) this._hoverScaleValue = hoverScaleOption
    const hoverCursor = options?.hoverCursor
    if (isVariableOf<string | null>(hoverCursor)) this._hoverCursorVar = this.createVary(hoverCursor)
    else if (hoverCursor !== undefined) this._hoverCursorValue = hoverCursor
    const hittable = options?.hittable
    if (isVariableOf<boolean>(hittable)) this._hittableVar = this.createVary(hittable)
    else if (hittable !== undefined) this._hittableValue = hittable
    // Not invalidators by default: a hover change repaints the layer only when something drawn depends
    // on it (see repaintOnPointerState).
    this._hovered = new Vary(false)
    this._pressed = new Vary(false)
    const alpha = options?.alpha
    if (isVariableOf<number>(alpha)) this._alphaVar = this.createVary(alpha.map(clampAlpha))
    else if (alpha !== undefined) this._alphaValue = clampAlpha(alpha)
    this._viewBox = this.createVar(
      options?.viewBox ?? (options?.size ? ViewBox.strictSize(options.size) : ViewBox.min),
      true
    )
    const hoverScale = options?.hoverScale
    if (hoverScale !== undefined && (isVariableOf(hoverScale) || hoverScale !== 1)) {
      this.repaintOnPointerState()
    }
  }

  /**
   * Makes changes of {@link hovered} and {@link pressed} repaint the view's layer. Without it, hovering
   * a view costs nothing to draw. It is turned on by itself for a view with a `hoverScale`, and for one
   * whose layout or drawing reads `hovered` or `pressed`; call it from a subclass that draws its hover
   * state some other way.
   */
  protected repaintOnPointerState(): void {
    if (this._pointerStateRepaints) {
      return
    }
    this._pointerStateRepaints = true
    this.registerVar(this._hovered)
    this.registerVar(this._pressed)
  }

  protected override handleSubscribed(): SubscribedResult {
    this._attached.value = true
    return this._onMounted?.()
  }

  protected override handleUnsubscribed(): void {
    this._attached.value = false
    this._hovered.value = false
    this._pressed.value = false
    this._downAction = null
  }

  get visible(): Var<boolean> {
    return this._visible
  }

  set visible(value: boolean) {
    this._visible.value = value
  }

  get enabled(): Var<boolean> {
    return this._enabled
  }

  set enabled(value: boolean) {
    this._enabled.value = value
  }

  get location(): Var<Point> {
    return this._location
  }

  set location(value: Point) {
    this._location.value = value
  }

  get viewBox(): Var<ViewBox> {
    return this._viewBox
  }

  set viewBox(value: ViewBox) {
    this._viewBox.value = value
  }

  /** Opacity from 0 to 1, multiplied into the parent's; values outside are clamped. */
  get alpha(): Var<number> {
    this._alphaVar ??= this.createVary(this._alphaValue)
    return this._alphaVar
  }

  set alpha(value: number) {
    value = clampAlpha(value)
    if (this._alphaVar) this._alphaVar.value = value
    else if (this._alphaValue !== value) {
      this._alphaValue = value
      this.invalidate()
    }
  }

  /** Rotation in radians about the centre of the view's bounds. */
  get rotation(): Var<number> {
    this._rotationVar ??= this.createVary(this._rotationValue)
    return this._rotationVar
  }

  set rotation(value: number) {
    if (this._rotationVar) this._rotationVar.value = value
    else if (this._rotationValue !== value) {
      this._rotationValue = value
      this.invalidate()
    }
  }

  /** Uniform scale about the centre of the view's bounds. */
  get scale(): Var<number> {
    this._scaleVar ??= this.createVary(this._scaleValue)
    return this._scaleVar
  }

  set scale(value: number) {
    if (this._scaleVar) this._scaleVar.value = value
    else if (this._scaleValue !== value) {
      this._scaleValue = value
      this.invalidate()
    }
  }

  /** The scale applied on top of {@link scale} while hovered. */
  get hoverScale(): Var<number> {
    this._hoverScaleVar ??= this.createVary(this._hoverScaleValue)
    return this._hoverScaleVar
  }

  set hoverScale(value: number) {
    if (value !== 1) {
      this.repaintOnPointerState()
    }
    if (this._hoverScaleVar) this._hoverScaleVar.value = value
    else if (this._hoverScaleValue !== value) {
      this._hoverScaleValue = value
      this.invalidate()
    }
  }

  /** Whether the view takes pointer input. */
  get hittable(): Var<boolean> {
    this._hittableVar ??= this.createVary(this._hittableValue)
    return this._hittableVar
  }

  set hittable(value: boolean) {
    if (this._hittableVar) this._hittableVar.value = value
    else if (this._hittableValue !== value) {
      this._hittableValue = value
      this.invalidate()
    }
  }

  /** The cursor shown while the pointer is over the view; null leaves it to the scene. */
  get hoverCursor(): Var<string | null> {
    this._hoverCursorVar ??= this.createVary(this._hoverCursorValue)
    return this._hoverCursorVar
  }

  set hoverCursor(value: string | null) {
    if (this._hoverCursorVar) this._hoverCursorVar.value = value
    else if (this._hoverCursorValue !== value) {
      this._hoverCursorValue = value
      this.invalidate()
    }
  }

  private get _alphaNow(): number {
    return this._alphaVar ? this._alphaVar.value : this._alphaValue
  }

  private get _rotationNow(): number {
    return this._rotationVar ? this._rotationVar.value : this._rotationValue
  }

  private get _scaleNow(): number {
    return this._scaleVar ? this._scaleVar.value : this._scaleValue
  }

  private get _hoverScaleNow(): number {
    return this._hoverScaleVar ? this._hoverScaleVar.value : this._hoverScaleValue
  }

  /** Whether the pointer is over the view. Read while laying out or drawing, its changes repaint the view. */
  get hovered(): Var<boolean> {
    if (!this._pointerStateRepaints && isPainting()) {
      this.repaintOnPointerState()
    }
    return this._hovered
  }

  /** Whether the primary button is down on the view. Read while laying out or drawing, its changes repaint the view. */
  get pressed(): Var<boolean> {
    if (!this._pointerStateRepaints && isPainting()) {
      this.repaintOnPointerState()
    }
    return this._pressed
  }

  get attached(): Var<boolean> {
    return this._attached
  }

  get onClick(): EventObserver<ViewClickEvent> {
    return this._onClick
  }

  /**
   * Lays the view out in `context`: its bounds in its parent's coordinates and whether it is on
   * screen. Null when the view is hidden. Layouts override this to place their children.
   */
  getDrawState(context: LayoutContext): DrawState | null {
    if (!this._visible.value) {
      return null
    }
    const measuredBox = this._viewBox.value.constrainBy(context.viewBox)
    const bounds = this._getDrawBounds(measuredBox)
    const visibleInScreen = context.isVisible(bounds)
    return new DrawStateImpl(this, context.offset, bounds, measuredBox, visibleInScreen, context.screenBounds)
  }

  getDrawBounds(measuredBox: ViewBox): RectBounds {
    return this._getDrawBounds(measuredBox)
  }

  protected _getDrawBounds(viewBox: ViewBox): RectBounds {
    const visibleBounds = this.doGetDrawBounds(viewBox)
    const location = this._location.value
    if (location.isZero) {
      return visibleBounds
    }
    return visibleBounds.shift(location)
  }

  /** The view's size within the box its parent offers, before its location is added. */
  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    return RectBounds.fromSize(
      new Size(
        measuredBox.width === "min"
          ? measuredBox.minWidth
          : measuredBox.width === "max"
            ? measuredBox.maxWidth
            : measuredBox.width,
        measuredBox.height === "min"
          ? measuredBox.minHeight
          : measuredBox.height === "max"
            ? measuredBox.maxHeight
            : measuredBox.height
      )
    )
  }

  /**
   * Draws the view as laid out in `state`: applies its location, scale, rotation and alpha, calls
   * {@link doDraw}, and restores the context.
   */
  draw(context: CanvasRenderingContext2D, state: DrawState): void {
    if (!this._visible.value) {
      return
    }
    const viewAlpha = this._alphaNow
    if (viewAlpha === 0) {
      return
    }
    const rotation = this._rotationNow
    const baseScale = this._scaleNow
    if (!this._pointerStateRepaints && this._hoverScaleNow !== 1) {
      this.repaintOnPointerState()
    }
    const hoverScale = this._hovered.value ? this._hoverScaleNow : 1
    const effectiveScale = baseScale * hoverScale
    const location = this._location.value
    const innerState = addOffsetToDrawState(state, location)
    // Scaling back with 1/scale leaves rounding in the context's transform, and every later frame of
    // the layer then draws a hair off (no longer pixel-aligned); a scaled or rotated view puts the
    // transform back exactly.
    const transformed = effectiveScale !== 1 || rotation !== 0
    const saved = transformed ? context.getTransform() : null

    context.translate(location.x, location.y)

    if (effectiveScale !== 1) {
      const centerX = state.localBounds.size.width / 2
      const centerY = state.localBounds.size.height / 2
      context.translate(centerX, centerY)
      context.scale(effectiveScale, effectiveScale)
      context.translate(-centerX, -centerY)
    }

    if (rotation !== 0) {
      context.translate(state.localBounds.size.width / 2, state.localBounds.size.height / 2)
      context.rotate(rotation)
      context.translate(-state.localBounds.size.width / 2, -state.localBounds.size.height / 2)
    }

    if (viewAlpha === 1) {
      this.doDraw(context, innerState)
    } else {
      const globalAlpha = context.globalAlpha
      context.globalAlpha = globalAlpha * viewAlpha
      this.doDraw(context, innerState)
      context.globalAlpha = globalAlpha
    }

    if (saved) {
      context.setTransform(saved)
      return
    }

    context.translate(-location.x, -location.y)
  }

  private _downAction: PointerActionEvent | null = null

  handleMouseLeave(): void {
    if (this._downAction) {
      this._downAction = null
    }
    this._hovered.value = false
    this._pressed.value = false
  }

  /**
   * Forgets a press in progress, keeping the hover: `pressed` turns false and the release does not
   * click. The scene calls it when a pan takes over a press (see `Scene.holdHover`).
   */
  cancelPress(): void {
    this._downAction = null
    this._pressed.value = false
  }

  /**
   * The event with its position mapped into this view's untransformed frame: undoes the scale
   * (including the hover scale while hovered) and the rotation that {@link draw} applies about the
   * centre of the view's bounds. The same event when the view is not transformed.
   */
  protected toLocalAction(action: PointerActionEvent, state: DrawState): PointerActionEvent {
    const rotation = this._rotationNow
    const scale = this._scaleNow * (this._hovered.value ? this._hoverScaleNow : 1)
    if (rotation === 0 && scale === 1) {
      return action
    }
    const bounds = state.localBounds
    const pivotX = state.globalOffset.x + bounds.x + bounds.width / 2
    const pivotY = state.globalOffset.y + bounds.y + bounds.height / 2
    const position = inverseRotateScale(action.position, pivotX, pivotY, rotation, scale)
    return action.with({ position })
  }

  handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    if (!this._visible.value) {
      return false
    }
    if (!this._enabled.value) {
      return false
    }
    if (action.type === "leave") {
      this._hovered.value = false
      this._pressed.value = false
      if (this._downAction) {
        this._downAction = null
      }
      return false
    }
    if (!state.visibleInScreen) {
      return false
    }
    if (!(this._hittableVar ? this._hittableVar.value : this._hittableValue)) {
      return false
    }
    const localAction = this.toLocalAction(action, state)
    const actionPosition = localAction.position.subtract(state.globalOffset)
    const bounds = state.localBounds
    const slop = this.hitSlop(localAction)
    if (!(slop > 0 ? bounds.withPadding(slop) : bounds).contains(actionPosition)) {
      this._hovered.value = false
      this._pressed.value = false
      if (this._downAction) {
        this._downAction = null
      }
      return false
    }
    const context: HitTestContext = {
      context: action.context,
      viewportPosition: action.viewportPosition,
      position: actionPosition,
      localBounds: bounds,
    }
    const hit = this.hitTest(context)
    if (!hit) {
      if (this._downAction !== null) {
        this._downAction = null
      }
      this._hovered.value = false
      this._pressed.value = false
      return false
    }
    action.target = this
    this._hovered.value = true
    if (this._downAction !== null) {
      if (this._downAction.viewportPosition.distance(action.viewportPosition) > action.clickSlop) {
        this._downAction = null
        this._pressed.value = false
      }
    }
    if (action.type === "down") {
      if (action.button === 0) {
        this._downAction = action
        this._pressed.value = true
      }
    } else if (action.type === "up") {
      const downAction = this._downAction
      this._downAction = null
      this._pressed.value = false
      if (downAction !== null && downAction.button === 0 && action.button === 0) {
        const event: ViewClickEvent = {
          target: this,
          position: action.position,
          viewportPosition: action.viewportPosition,
          localBounds: bounds,
          localPosition: actionPosition,
          pointerType: action.pointerType,
        }
        action.deliverClick(() => this._onClick.dispatch(event, console.error))
      }
    }
    const cursor = this._hoverCursorVar ? this._hoverCursorVar.value : this._hoverCursorValue
    if (cursor != null) {
      action.cursor = cursor
    }
    return true
  }

  /**
   * Draws the view's content in its own coordinates: `(0, 0)` is its top-left corner and
   * `state.localBounds.size` its size. Override this in a custom view.
   */
  protected doDraw(_context: CanvasRenderingContext2D, _state: DrawState): void {}

  /**
   * Whether a pointer inside the view's bounds hits it; `context.position` is relative to the view's
   * parent, like its location. Default true: the whole rectangle.
   */
  protected hitTest(_context: HitTestContext): boolean {
    return true
  }

  /**
   * How far outside its bounds, in its own units, a pointer may still reach {@link hitTest}: room for
   * a hit tolerance around thin shapes. Default 0.
   */
  protected hitSlop(_action: PointerActionEvent): number {
    return 0
  }
}

/**
 * `point` moved by the inverse of a rotation by `rotation` radians and a uniform `scale`, both about
 * `(pivotX, pivotY)`.
 */
function clampAlpha(value: number): number {
  return value < 0 ? 0 : Math.min(value, 1)
}

export function inverseRotateScale(point: Point, pivotX: number, pivotY: number, rotation: number, scale: number): Point {
  let dx = point.x - pivotX
  let dy = point.y - pivotY
  if (scale !== 1 && scale !== 0) {
    dx /= scale
    dy /= scale
  }
  if (rotation !== 0) {
    const cos = Math.cos(-rotation)
    const sin = Math.sin(-rotation)
    const rx = dx * cos - dy * sin
    const ry = dx * sin + dy * cos
    dx = rx
    dy = ry
  }
  return new Point(pivotX + dx, pivotY + dy)
}

export interface HitTestContext {
  readonly context: CanvasRenderingContext2D
  readonly viewportPosition: Point
  /** The pointer, in the coordinates of the view's parent (like its location). */
  readonly position: Point
  /** The view's bounds as laid out, in its parent's coordinates: where it lies and how big it is. */
  readonly localBounds: RectBounds
}

export interface ViewClickEvent {
  readonly target: View
  readonly position: Point
  readonly viewportPosition: Point
  readonly localBounds: RectBounds
  readonly localPosition: Point
  /**
   * What clicked: `"mouse"`, `"touch"` or `"pen"` (or another `PointerEvent.pointerType`), from the
   * pointer that pressed and released. A click held back by the scene's `clickDelay` keeps it.
   */
  readonly pointerType: PointerKind
}

export function updateOptions<T extends ViewOptions, TParentOptions extends ViewOptions = ViewOptions>(
  options: T | null | undefined,
  change: TParentOptions | ((options: T) => TParentOptions)
): TParentOptions | undefined {
  if (!options) {
    if (typeof change === "function") {
      return undefined
    }
    return change as TParentOptions
  }
  if (typeof change === "function") {
    return {
      ...options,
      ...change(options),
    }
  }
  return {
    ...options,
    ...change,
  }
}

export interface DrawState {
  readonly view: View
  readonly globalOffset: Point
  readonly localBounds: RectBounds
  readonly measuredBox: ViewBox
  readonly visibleInScreen: boolean
  readonly screenBounds: RectBounds
  readonly children?: DrawState[]
  readonly childrenOffsets?: Point[]

  shiftGlobal(offset: Point): DrawState
}

export class DrawStateImpl implements DrawState {
  constructor(
    public readonly view: View,
    public readonly globalOffset: Point,
    public readonly localBounds: RectBounds,
    public readonly measuredBox: ViewBox,
    public readonly visibleInScreen: boolean,
    public readonly screenBounds: RectBounds,
    public readonly children?: DrawState[],
    public readonly childrenOffsets?: Point[],
    private readonly _shiftGlobal?: (offset: Point) => DrawState
  ) {}

  shiftGlobal(offset: Point): DrawState {
    if (this._shiftGlobal) {
      return this._shiftGlobal(offset)
    }
    return new ShiftedDrawState(this, offset)
  }
}

/**
 * A state moved by `offset` in scene coordinates. Its children are moved only when someone reads
 * them, and moving it again adds to the offset, so aligning nested layouts (each level moving its
 * subtree) costs one object per level instead of a copy of the whole subtree per level.
 */
class ShiftedDrawState implements DrawState {
  readonly globalOffset: Point
  private _visibleInScreen: boolean | undefined
  private _children: DrawState[] | undefined
  private _childrenShifted = false

  constructor(
    private readonly _base: DrawState,
    private readonly _offset: Point
  ) {
    this.globalOffset = _base.globalOffset.add(_offset)
  }

  get view(): View {
    return this._base.view
  }

  get localBounds(): RectBounds {
    return this._base.localBounds
  }

  get measuredBox(): ViewBox {
    return this._base.measuredBox
  }

  get screenBounds(): RectBounds {
    return this._base.screenBounds
  }

  get childrenOffsets(): Point[] | undefined {
    return this._base.childrenOffsets
  }

  get visibleInScreen(): boolean {
    if (this._visibleInScreen === undefined) {
      this._visibleInScreen = this._base.screenBounds.intersects(this._base.localBounds.shift(this.globalOffset))
    }
    return this._visibleInScreen
  }

  get children(): DrawState[] | undefined {
    if (!this._childrenShifted) {
      this._childrenShifted = true
      const offset = this._offset
      this._children = this._base.children?.map(child => child.shiftGlobal(offset))
    }
    return this._children
  }

  shiftGlobal(offset: Point): DrawState {
    return new ShiftedDrawState(this._base, this._offset.add(offset))
  }
}

export function addOffsetToDrawState(state: DrawState, offset: Point): DrawState {
  if (offset.isZero) {
    return state
  }
  return new DrawStateImpl(
    state.view,
    state.globalOffset.add(offset),
    state.localBounds.shift(offset.negate()),
    state.measuredBox,
    state.visibleInScreen,
    state.screenBounds,
    state.children,
    state.childrenOffsets
  )
}

/** The same state naming `view`; parents draw `state.view`, so a wrapper passes it its own. */
export function retargetDrawState(state: DrawState, view: View): DrawState {
  return new DrawStateImpl(
    view,
    state.globalOffset,
    state.localBounds,
    state.measuredBox,
    state.visibleInScreen,
    state.screenBounds,
    state.children,
    state.childrenOffsets
  )
}
