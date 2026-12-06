import type { Drawable, DrawableContent } from "../drawable"
import { Point } from "../geo/point"
import type { View } from "../view"
import type { PointerKind, PointerObserveEvent } from "./pointer-observer"

export type PointerActionEventType = "down" | "up" | "move" | "enter" | "leave"

export type PointerActionTarget = View | Drawable | DrawableContent | null | undefined

/**
 * Pointer input as views receive it. `viewportPosition` is in the surface's device pixels and
 * `position` in the coordinates of the layer being hit-tested (the camera already undone). A view
 * that claims the event sets `target`, and may set `cursor`; both are shared with the event it was
 * derived from.
 */
export interface PointerActionEvent {
  readonly type: PointerActionEventType
  readonly context: CanvasRenderingContext2D
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly button: number
  readonly viewportPosition: Point
  readonly movement: Point
  readonly position: Point
  readonly pointerId: number
  readonly pointerType: PointerKind

  cursor: string | null | undefined
  target: PointerActionTarget

  /**
   * How far, in the surface's device pixels, a pointer may move between going down and up and still
   * click. The scene sets it from its `clickSlop` (CSS pixels) and the device pixel ratio; default 5.
   */
  readonly clickSlop: number

  /**
   * Delivers a click: at once, or, when the scene holds clicks back to tell them from double-clicks
   * (`clickDelay`), once no second press followed; the clicks of a double-click are not delivered.
   * Views call it for their `onClick`; a custom view raising its own click events should too.
   */
  deliverClick(dispatch: () => void): void

  with(overrides: {
    readonly context?: CanvasRenderingContext2D
    readonly viewportPosition?: Point
    readonly type?: PointerActionEventType
    /** Overrides the position computed from the context (a view mapping into its own transform). */
    readonly position?: Point
  }): PointerActionEvent
}

type ObservedPointer = Omit<
  PointerObserveEvent,
  "pointerId" | "pointerType" | "isPrimary" | "pressure" | "buttons" | "preventDefault"
> &
  Partial<Pick<PointerObserveEvent, "pointerId" | "pointerType">>

export function createPointerActionEvent(params: {
  context: CanvasRenderingContext2D
  type: PointerActionEventType
  observeEvent: ObservedPointer
  viewportPosition: Point
  position?: Point
  parent?: PointerActionEvent | null
  /** See {@link PointerActionEvent.clickSlop}; taken from `parent` when it is given. Default 5. */
  clickSlop?: number
  /** Where clicks go; see {@link PointerActionEvent.deliverClick}. Taken from `parent`. Default: at once. */
  deliverClick?: (dispatch: () => void) => void
}): PointerActionEvent {
  const { context, type, observeEvent: e, viewportPosition, parent } = params
  const clickSlop = parent ? parent.clickSlop : (params.clickSlop ?? 5)
  const deliverClick = parent ? (dispatch: () => void) => parent.deliverClick(dispatch) : (params.deliverClick ?? callNow)
  let position = params.position
  if (!position) {
    const point = context.getTransform().inverse().transformPoint(new DOMPoint(viewportPosition.x, viewportPosition.y))
    position = new Point(point.x, point.y)
  }
  return {
    type: type,
    context: context,
    altKey: e.altKey,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    metaKey: e.metaKey,
    button: e.button,
    viewportPosition: viewportPosition,
    movement: e.movement,
    pointerId: e.pointerId ?? 1,
    pointerType: e.pointerType ?? "mouse",
    get cursor(): string | null | undefined {
      return parent != null ? parent.cursor : this._cursor
    },
    set cursor(value: string | null | undefined) {
      if (parent != null) {
        parent.cursor = value
      } else {
        this._cursor = value
      }
    },
    get target(): PointerActionTarget {
      return parent != null ? parent.target : this._target
    },
    set target(value: PointerActionTarget) {
      if (parent != null) {
        parent.target = value
      } else {
        this._target = value
      }
    },
    position: position,
    clickSlop,
    deliverClick,
    with(overrides): PointerActionEvent {
      const newContext = overrides.context ?? context
      const newViewport = overrides.viewportPosition ?? viewportPosition
      return createPointerActionEvent({
        context: newContext,
        type: overrides.type ?? type,
        observeEvent: e,
        viewportPosition: newViewport,
        // The position follows the context unless given, or unless nothing it depends on changed.
        position:
          overrides.position ??
          (overrides.context == null && overrides.viewportPosition == null ? this.position : undefined),
        parent: this,
      })
    },
  } as PointerActionEvent & {
    _cursor?: string | null
    _target?: PointerActionTarget
  }
}

function callNow(dispatch: () => void): void {
  dispatch()
}
