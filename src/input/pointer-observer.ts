import { addEventListener, DisposableAction, DisposableStore, type Disposiq, emptyDisposable, type IDisposable } from "@tioniq/disposiq"
import { LazyEventDispatcher } from "@tioniq/eventiq"
import { Point } from "../geo/point"

export type PointerKind = "mouse" | "touch" | "pen" | (string & {})

export interface PointerObserveEvent {
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  /** The button that changed: 0 primary, 1 middle, 2 secondary; -1 for a move. */
  readonly button: number
  /** The buttons held, as a bit mask (1 primary, 2 secondary, 4 middle). */
  readonly buttons: number
  /** Position in CSS pixels from the observed element's top-left (inside its border). */
  readonly viewportPosition: Point
  /** How far this pointer moved since its previous event, in CSS pixels. */
  readonly movement: Point
  readonly pointerId: number
  readonly pointerType: PointerKind
  /** Whether this is the first pointer of a multi-touch gesture, or the mouse. */
  readonly isPrimary: boolean
  readonly pressure: number
  /** Stops the browser's own handling of the underlying DOM event. */
  preventDefault(): void
}

export interface WheelObserveEvent {
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly viewportPosition: Point
  readonly delta: Point
  /** `WheelEvent.deltaMode`: 0 pixels, 1 lines, 2 pages. */
  readonly deltaMode: number
  /**
   * Stops the page from scrolling or zooming. Wheel events are not prevented by default, so a
   * canvas that does not handle the wheel leaves the page scrollable; whoever handles one calls this.
   */
  preventDefault(): void
}

export interface AddExternalElementOptions {
  /** Forward pointer events (default true). */
  mouseEvents?: boolean
  /** Forward wheel events (default true). */
  wheelEvents?: boolean
}

export interface PointerObserverOptions {
  /**
   * Captures a pointer on the element when it goes down, so a drag that leaves the element keeps
   * sending moves and its release until the pointer goes up. Default true.
   */
  readonly capture?: boolean
}

/**
 * Pointer input of one element: mouse, touch and pen through Pointer Events, with pointer capture,
 * plus the wheel and the context menu. Listeners are attached only while someone subscribes.
 */
export class PointerObserver implements IDisposable {
  private readonly _element: HTMLElement
  /** Every DOM listener attached, so {@link dispose} can remove them whoever still subscribes. */
  private readonly _listeners = new DisposableStore()
  private readonly _capture: boolean
  private readonly _activePointers = new Map<number, Point>()
  private readonly _lastPositions = new Map<number, Point>()
  private _coreUsers = 0
  private _coreSubscription: Disposiq | null = null

  readonly onPointerDown: LazyEventDispatcher<PointerObserveEvent>
  readonly onPointerMove: LazyEventDispatcher<PointerObserveEvent>
  readonly onPointerUp: LazyEventDispatcher<PointerObserveEvent>
  /** The browser took the pointer away (a scroll gesture, a lost capture, the window losing focus). */
  readonly onPointerCancel: LazyEventDispatcher<PointerObserveEvent>
  readonly onPointerEnter: LazyEventDispatcher<PointerObserveEvent>
  readonly onPointerLeave: LazyEventDispatcher<PointerObserveEvent>
  readonly onWheel: LazyEventDispatcher<WheelObserveEvent>
  /** Subscribing prevents the browser's context menu on the element. */
  readonly onContextMenu: LazyEventDispatcher<PointerObserveEvent>

  constructor(element: HTMLElement, options?: PointerObserverOptions) {
    this._element = element
    this._capture = options?.capture ?? true
    this.onPointerDown = this._createCoreDispatcher()
    this.onPointerMove = this._createCoreDispatcher()
    this.onPointerUp = this._createCoreDispatcher()
    this.onPointerCancel = this._createCoreDispatcher()
    this.onPointerEnter = this._createCoreDispatcher()
    this.onPointerLeave = this._createCoreDispatcher()
    this.onWheel = new LazyEventDispatcher<WheelObserveEvent>(dispatcher =>
      this._listen(
        this._element,
        "wheel",
        (e: WheelEvent) => {
          dispatcher.dispatch(this._convertWheelEvent(e, this._viewportPosition(e)))
        },
        { passive: false },
      ),
    )
    this.onContextMenu = new LazyEventDispatcher<PointerObserveEvent>(dispatcher =>
      this._listen(this._element, "contextmenu", (e: MouseEvent) => {
        e.preventDefault()
        dispatcher.dispatch(this._convertMouseEvent(e, this._viewportPosition(e), Point.zero))
      }),
    )
  }

  /** Whether {@link dispose} was called. */
  get disposed(): boolean {
    return this._listeners.disposed
  }

  /**
   * Removes every DOM listener, including those kept by subscribers that never unsubscribed (a
   * controller whose disposable was dropped); nothing is raised afterwards. The scene calls it.
   */
  dispose(): void {
    if (this._listeners.disposed) {
      return
    }
    this._listeners.dispose()
    this._coreSubscription = null
    this._activePointers.clear()
    this._lastPositions.clear()
  }

  /** Adds a DOM listener that {@link dispose} removes; none once disposed. */
  private _listen<E extends Event>(
    target: HTMLElement,
    name: string,
    handler: (e: E) => void,
    options?: AddEventListenerOptions,
  ): Disposiq {
    if (this._listeners.disposed) {
      return emptyDisposable
    }
    const listener = addEventListener<E>(target, name, handler, options)
    this._listeners.add(listener)
    return new DisposableAction(() => {
      this._listeners.remove(listener)
      listener.dispose()
    })
  }

  get element(): HTMLElement {
    return this._element
  }

  /** The pointers currently down (or touching), by id, at their last position. */
  get activePointers(): ReadonlyMap<number, Point> {
    return this._activePointers
  }

  /**
   * Forwards pointer and wheel events of an element laid over this one (a toolbar, a label) as if
   * they happened on this element. Events outside this element's box are dropped.
   */
  addExternalElement(element: HTMLElement, options?: AddExternalElementOptions): Disposiq {
    const store = new DisposableStore()
    if (options?.mouseEvents ?? true) {
      const forward = (name: string, target: LazyEventDispatcher<PointerObserveEvent>) => {
        store.add(
          this._listen(element, name, (e: PointerEvent) => {
            const position = this._viewportPosition(e)
            if (!this._isInside(position)) {
              return
            }
            target.dispatch(this._convertMouseEvent(e, position, this._movement(e, position)))
          }),
        )
      }
      forward("pointerdown", this.onPointerDown)
      forward("pointermove", this.onPointerMove)
      forward("pointerup", this.onPointerUp)
      forward("pointerleave", this.onPointerLeave)
      forward("pointerenter", this.onPointerEnter)
    }
    if (options?.wheelEvents ?? true) {
      store.add(
        this._listen(
          element,
          "wheel",
          (e: WheelEvent) => {
            const position = this._viewportPosition(e)
            if (!this._isInside(position)) {
              return
            }
            this.onWheel.dispatch(this._convertWheelEvent(e, position))
          },
          { passive: false },
        ),
      )
    }
    return store
  }

  /** Raises a leave as if the pointer left the element, for example when an overlay covers it. */
  simulateMouseLeave(): void {
    this._activePointers.clear()
    this._lastPositions.clear()
    this.onPointerLeave.dispatch({
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      button: -1,
      buttons: 0,
      viewportPosition: new Point(-1, -1),
      movement: Point.zero,
      pointerId: -1,
      pointerType: "mouse",
      isPrimary: true,
      pressure: 0,
      preventDefault: noop,
    })
  }

  /** A dispatcher whose subscription keeps the shared pointer listeners attached. */
  private _createCoreDispatcher(): LazyEventDispatcher<PointerObserveEvent> {
    return new LazyEventDispatcher<PointerObserveEvent>(() => {
      this._acquireCore()
      return new DisposableAction(() => this._releaseCore())
    })
  }

  private _acquireCore(): void {
    if (this._coreUsers++ > 0 || this._listeners.disposed) {
      return
    }
    const element = this._element
    const store = new DisposableStore()
    const on = (name: string, handler: (e: PointerEvent) => void) => {
      store.add(this._listen(element, name, handler))
    }
    on("pointerdown", e => {
      // Keeps the browser from also sending the compatibility mouse events and starting a native drag.
      e.preventDefault()
      const position = this._viewportPosition(e)
      this._activePointers.set(e.pointerId, position)
      if (this._capture && typeof element.setPointerCapture === "function") {
        try {
          element.setPointerCapture(e.pointerId)
        } catch {
          // The pointer is already gone (a synthetic event, or released meanwhile).
        }
      }
      const movement = this._movement(e, position)
      this.onPointerDown.dispatch(this._convertMouseEvent(e, position, movement))
    })
    on("pointermove", e => {
      const position = this._viewportPosition(e)
      if (this._activePointers.has(e.pointerId)) {
        this._activePointers.set(e.pointerId, position)
      }
      const movement = this._movement(e, position)
      this.onPointerMove.dispatch(this._convertMouseEvent(e, position, movement))
    })
    const end = (e: PointerEvent, target: LazyEventDispatcher<PointerObserveEvent>) => {
      const position = this._viewportPosition(e)
      const movement = this._movement(e, position)
      const wasActive = this._activePointers.delete(e.pointerId)
      if (e.pointerType !== "mouse") {
        this._lastPositions.delete(e.pointerId)
      }
      if (wasActive || target === this.onPointerUp) {
        target.dispatch(this._convertMouseEvent(e, position, movement))
      }
    }
    on("pointerup", e => end(e, this.onPointerUp))
    on("pointercancel", e => end(e, this.onPointerCancel))
    on("lostpointercapture", e => {
      // A capture lost without an up or cancel (an element removed, a capture released by script).
      if (this._activePointers.has(e.pointerId)) {
        end(e, this.onPointerCancel)
      }
    })
    on("pointerenter", e => {
      const position = this._viewportPosition(e)
      this._lastPositions.set(e.pointerId, position)
      this.onPointerEnter.dispatch(this._convertMouseEvent(e, position, Point.zero))
    })
    on("pointerleave", e => {
      const position = this._viewportPosition(e)
      // A pointer still down keeps its last position, so a drag that leaves loses no movement.
      if (!this._activePointers.has(e.pointerId)) {
        this._lastPositions.delete(e.pointerId)
      }
      this.onPointerLeave.dispatch(this._convertMouseEvent(e, position, Point.zero))
    })
    this._coreSubscription = store
  }

  private _releaseCore(): void {
    if (--this._coreUsers > 0) {
      return
    }
    this._coreSubscription?.dispose()
    this._coreSubscription = null
    this._activePointers.clear()
    this._lastPositions.clear()
  }

  private _movement(e: PointerEvent, position: Point): Point {
    const last = this._lastPositions.get(e.pointerId)
    this._lastPositions.set(e.pointerId, position)
    return last ? position.subtract(last) : Point.zero
  }

  /** The event's position from the element's content box, where a canvas shows its bitmap. */
  private _viewportPosition(event: MouseEvent): Point {
    const element = this._element
    const rect = element.getBoundingClientRect()
    let x = event.clientX - rect.left - (element.clientLeft || 0)
    let y = event.clientY - rect.top - (element.clientTop || 0)
    // Padding moves the content box in; a computed style is cheap to read when nothing is dirty.
    const style = typeof globalThis.getComputedStyle === "function" ? globalThis.getComputedStyle(element) : null
    if (style) {
      const left = Number.parseFloat(style.paddingLeft)
      const top = Number.parseFloat(style.paddingTop)
      if (left > 0) x -= left
      if (top > 0) y -= top
    }
    return new Point(x, y)
  }

  private _isInside(position: Point): boolean {
    const element = this._element
    return (
      position.x >= 0 && position.y >= 0 && position.x <= element.clientWidth && position.y <= element.clientHeight
    )
  }

  private _convertMouseEvent(event: MouseEvent, viewportPosition: Point, movement: Point): PointerObserveEvent {
    const pointer = event as Partial<PointerEvent>
    return {
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      button: event.button,
      buttons: event.buttons,
      viewportPosition,
      movement,
      pointerId: pointer.pointerId ?? 1,
      pointerType: pointer.pointerType || "mouse",
      isPrimary: pointer.isPrimary ?? true,
      pressure: pointer.pressure ?? 0,
      preventDefault: () => event.preventDefault(),
    }
  }

  private _convertWheelEvent(event: WheelEvent, viewportPosition: Point): WheelObserveEvent {
    return {
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      viewportPosition,
      delta: new Point(event.deltaX, event.deltaY),
      deltaMode: event.deltaMode,
      preventDefault: () => event.preventDefault(),
    }
  }
}

function noop(): void {}
