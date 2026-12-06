import { type EventObserver, EventSafeDispatcher } from "@tioniq/eventiq"

export interface FrameSchedulerOptions {
  /**
   * Asks for `callback` to run before the next frame. Defaults to `requestAnimationFrame`, read when
   * a frame is first needed, so creating a scheduler touches no DOM. Tests and non-browser hosts pass
   * their own.
   */
  readonly requestFrame?: (callback: () => void) => unknown
  /**
   * Receives an error thrown while a frame ran: by a scheduled action, a frame listener, an
   * animation step, or a view's layout or drawing. Default `console.error`. The frame carries on with
   * everything else.
   */
  readonly onError?: (error: unknown) => void
}

/**
 * Runs frames on demand: a frame is requested only when something is scheduled or someone holds the
 * loop, so an idle scene costs nothing.
 *
 * Every {@link Scene} and {@link Surface} draws and animates through one scheduler. By default they
 * all share {@link defaultScheduler}, so every scene on the page draws in the same frame; pass
 * `scheduler` in their options to give a scene its own loop (for example to drive it by hand in tests).
 */
export class FrameScheduler {
  private readonly _onUpdate = new EventSafeDispatcher<void>()
  private readonly _onDraw = new EventSafeDispatcher<void>()
  private readonly _reportError = (error: unknown) => this.reportError(error)
  private readonly _actions: (() => void)[] = []
  private readonly _requestFrame: ((callback: () => void) => unknown) | undefined
  private _autoUpdate = false
  /** Holders of the frame loop (see acquireAutoUpdate); the loop runs while any holds it. */
  private _holders = 0
  private _scheduled = false
  private _updating = false

  /**
   * Receives errors thrown while a frame runs (see {@link FrameSchedulerOptions.onError}). Default
   * `console.error`.
   */
  onError: (error: unknown) => void

  constructor(options?: FrameSchedulerOptions) {
    this._requestFrame = options?.requestFrame
    this.onError = options?.onError ?? defaultOnError
  }

  /** Hands an error to {@link onError}; an error thrown by the handler itself goes to the console. */
  reportError(error: unknown): void {
    try {
      this.onError(error)
    } catch (handlerError) {
      console.error(error, handlerError)
    }
  }

  get updating(): boolean {
    return this._updating
  }

  /**
   * Raised once per frame, after the actions passed to {@link scheduleUpdate} and before
   * {@link onDraw}: animations, tweens, chases and glides step here, so what they set is drawn in the
   * same frame. A listener that throws is reported to {@link onError} and does not stop the others.
   */
  get onUpdate(): EventObserver<void> {
    return this._onUpdate
  }

  /**
   * Raised once per frame, last, after {@link onUpdate}: scenes draw here, so a frame shows every
   * change its actions and animations made. A listener that throws is reported to {@link onError}.
   */
  get onDraw(): EventObserver<void> {
    return this._onDraw
  }

  /** Whether a frame is requested after every frame: the flag is set, or someone holds the loop. */
  get autoUpdate(): boolean {
    return this._autoUpdate || this._holders > 0
  }

  set autoUpdate(value: boolean) {
    this._autoUpdate = value
    if (value && !this._scheduled) {
      this.scheduleUpdate()
    }
  }

  /** How many hold the frame loop now. */
  get holders(): number {
    return this._holders
  }

  /**
   * Keeps the frame loop running until the returned release is called. Every animation holds it for
   * its own life, so the first of two overlapping animations to finish does not stop the frames the
   * other still needs. Releasing twice does nothing.
   */
  acquireAutoUpdate(): () => void {
    this._holders++
    if (!this._scheduled) {
      this.scheduleUpdate()
    }
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      this._holders--
    }
  }

  /** Requests a frame, running `action` at its start. Requests made before the frame share it. */
  scheduleUpdate(action?: () => void): void {
    if (action != undefined) {
      this._actions.push(action)
    }
    if (this._scheduled) {
      return
    }
    this._scheduled = true
    const requestFrame = this._requestFrame ?? globalThis.requestAnimationFrame
    requestFrame(() => this._update())
  }

  /**
   * Runs `callback` once per frame with the eased progress from 0 to 1 over `duration` milliseconds,
   * holding the frame loop meanwhile. Disposing the result stops it early. A callback that throws
   * stops the animation (without `onFinished`) and is reported to {@link onError}.
   */
  animate(
    callback: (progress: number) => void,
    options?: {
      readonly duration?: number
      readonly interpolate?: (progress: number) => number
      readonly onFinished?: () => void
      readonly now?: () => number
    },
  ): { dispose(): void } {
    const duration = options?.duration ?? 1000
    const interpolate = options?.interpolate
    const now = options?.now ?? (() => performance.now())
    const startTime = now()
    let release: (() => void) | null = null
    let subscription: { dispose(): void } | null = null
    let finished = false
    const stop = () => {
      if (finished) {
        return
      }
      finished = true
      subscription?.dispose()
      release?.()
    }
    const step = () => {
      if (finished) {
        return
      }
      const progress = duration > 0 ? Math.min(1, (now() - startTime) / duration) : 1
      try {
        callback(interpolate ? interpolate(progress) : progress)
      } catch (error) {
        stop()
        this.reportError(error)
        return
      }
      if (progress >= 1) {
        stop()
        options?.onFinished?.()
      }
    }
    subscription = this._onUpdate.subscribe(step)
    // Held for this animation's life only: a shared on/off flag let the first of two overlapping
    // animations stop the frame loop for the other.
    release = this.acquireAutoUpdate()
    step()
    return { dispose: stop }
  }

  private _update(): void {
    this._scheduled = false
    this._updating = true
    const actions = this._actions.splice(0)
    for (const action of actions) {
      try {
        action()
      } catch (error) {
        this.reportError(error)
      }
    }
    this._onUpdate.dispatch(undefined, this._reportError)
    this._onDraw.dispatch(undefined, this._reportError)
    this._updating = false
    if (this.autoUpdate && !this._scheduled) {
      this.scheduleUpdate()
    }
  }
}

function defaultOnError(error: unknown): void {
  console.error("sceniq: error during a frame", error)
}

/** The scheduler every scene and surface uses unless given another. */
export const defaultScheduler: FrameScheduler = /* @__PURE__ */ new FrameScheduler()
