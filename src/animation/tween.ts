import type { IDisposable } from "@tioniq/disposiq"
import { Color } from "../color/color"
import { Point } from "../geo/point"
import { defaultScheduler, type FrameScheduler } from "../update/scheduler"
import type { AnimationInterpolator } from "./interpolator"
import { motionDuration } from "./reduced-motion"

/** Anything with a writable `value`: an eventiq `Vary`, a view property's variable, or a plain object. */
export interface TweenTarget<T> {
  value: T
}

/** An easing: an {@link AnimationInterpolator} or a function from linear progress (0 to 1) to eased progress. */
export type Easing = AnimationInterpolator | ((progress: number) => number)

export interface TweenOptions<T> {
  /** Milliseconds. Default 300. */
  readonly duration?: number
  /** Default linear. Overshooting easings (bounce, overshoot) may take the value past `to` and back. */
  readonly easing?: Easing
  /** Where to start. Default: the target's value when the tween starts. */
  readonly from?: T
  /**
   * How to blend two values. Numbers, {@link Point}s and {@link Color}s are blended without one; any
   * other type needs it.
   */
  readonly lerp?: (from: T, to: T, progress: number) => T
  /** The frame loop to run on. Default {@link defaultScheduler}; pass the scene's when it has its own. */
  readonly scheduler?: FrameScheduler
  /** Called once the target holds `to`; not called when the tween is stopped or replaced early. */
  readonly onFinished?: () => void
  /**
   * Animates even when the user prefers reduced motion. By default such a user gets `to` at once,
   * so use this for changes that are not motion (a progress value, a colour fade that carries meaning).
   */
  readonly ignoreReducedMotion?: boolean
}

/** A running tween. Disposing it stops the value where it is. */
export interface Tween extends IDisposable {
  /** Whether it is still running. */
  readonly running: boolean
  /** Stops it and sets the target to its end value at once. */
  finish(): void
}

const running = /* @__PURE__ */ new WeakMap<object, Tween>()

/**
 * Animates `target.value` to `to` over `duration` milliseconds, one step per frame on the scheduler.
 *
 * Because views take eventiq variables for their properties, tweening the variable animates every
 * view bound to it, and each frame redraws only the layers those views are in. A new tween of the
 * same target replaces the one running, so a hover that ends halfway turns back smoothly from where
 * the value is.
 *
 * ```ts
 * const size = createVar(10)
 * layer.add(new RoundedRectangleView({ size: size.map(s => new Size(s, s)) }))
 * tween(size, 40, { duration: 500, easing: animationInterpolators.overshoot })
 * ```
 */
export function tween<T>(target: TweenTarget<T>, to: T, options?: TweenOptions<T>): Tween {
  running.get(target)?.dispose()
  const from = options?.from !== undefined ? options.from : target.value
  const lerp = options?.lerp ?? defaultLerp<T>(from, to)
  const easing = options?.easing
  const ease = easing === undefined ? undefined : typeof easing === "function" ? easing : (p: number) => easing.interpolate(p)
  const scheduler = options?.scheduler ?? defaultScheduler
  let active = true
  // Set below; a zero duration finishes inside `animate`, before it is.
  let handle: Tween | null = null
  const end = () => {
    active = false
    if (running.get(target) === handle) {
      running.delete(target)
    }
  }
  const animation = scheduler.animate(
    progress => {
      target.value = progress >= 1 && !ease ? to : lerp(from, to, progress)
    },
    {
      duration: motionDuration(options?.duration ?? 300, options?.ignoreReducedMotion),
      interpolate: ease,
      onFinished: () => {
        // An easing need not end exactly at 1; the last frame lands on `to`.
        target.value = to
        end()
        options?.onFinished?.()
      },
    },
  )
  handle = {
    get running() {
      return active
    },
    dispose() {
      if (!active) {
        return
      }
      end()
      animation.dispose()
    },
    finish() {
      if (!active) {
        return
      }
      end()
      animation.dispose()
      target.value = to
      options?.onFinished?.()
    },
  }
  if (active) {
    running.set(target, handle)
  }
  return handle
}

/** Linear interpolation of numbers. */
export function lerpNumber(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

/** Linear interpolation of points. */
export function lerpPoint(from: Point, to: Point, progress: number): Point {
  return new Point(lerpNumber(from.x, to.x, progress), lerpNumber(from.y, to.y, progress))
}

/** Linear interpolation of colours, channel by channel, alpha included. Progress outside 0 to 1 is clamped. */
export function lerpColor(from: Color, to: Color, progress: number): Color {
  const p = progress < 0 ? 0 : progress > 1 ? 1 : progress
  return new Color(
    Math.round(lerpNumber(from.r, to.r, p)),
    Math.round(lerpNumber(from.g, to.g, p)),
    Math.round(lerpNumber(from.b, to.b, p)),
    Math.round(lerpNumber(from.a, to.a, p)),
  )
}

function defaultLerp<T>(from: T, to: T): (from: T, to: T, progress: number) => T {
  if (typeof from === "number" && typeof to === "number") {
    return lerpNumber as unknown as (from: T, to: T, progress: number) => T
  }
  if (from instanceof Point && to instanceof Point) {
    return lerpPoint as unknown as (from: T, to: T, progress: number) => T
  }
  if (from instanceof Color && to instanceof Color) {
    return lerpColor as unknown as (from: T, to: T, progress: number) => T
  }
  throw new Error("tween: give a `lerp` option to blend values that are not numbers, points or colours")
}
