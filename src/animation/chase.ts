import type { IDisposable } from "@tioniq/disposiq"
import { Point } from "../geo/point"
import { defaultScheduler, type FrameScheduler } from "../update/scheduler"
import { prefersReducedMotion } from "./reduced-motion"
import type { TweenTarget } from "./tween"

/**
 * How a {@link chase} approaches its goal:
 *
 * - `"exponential"`: covers the same share of the distance left in every equal stretch of time (about
 *   63% per time constant). It starts at full speed and slows down; a new goal changes its speed at once.
 * - `"critical"`: a critically damped spring. It speeds up from rest, slows down and never overshoots;
 *   a new goal keeps the speed it has, so even a goal moving every frame gives a smooth curve.
 */
export type ChaseMode = "exponential" | "critical"

/** Turns values of a type into a list of numbers and back, so that {@link chase} can move them. */
export interface ChaseVector<T> {
  toArray(value: T): readonly number[]
  fromArray(values: readonly number[]): T
}

export interface ChaseOptions<T> {
  /** Milliseconds; the larger, the slower. Default 100. */
  readonly timeConstant?: number
  /** Default `"exponential"`. */
  readonly mode?: ChaseMode
  /**
   * How close (in every component) the value must come to the goal, and for `"critical"` how slow
   * it must be, before it is set exactly to the goal and the chase stops asking for frames.
   * Default 0.01.
   */
  readonly precision?: number
  /** For values that are not numbers or {@link Point}s: how to turn them into numbers and back. */
  readonly vector?: ChaseVector<T>
  /** The frame loop to run on. Default {@link defaultScheduler}; pass the scene's when it has its own. */
  readonly scheduler?: FrameScheduler
  /**
   * Moves even when the user prefers reduced motion. By default such a user gets the goal at once,
   * so use this for changes that are not motion.
   */
  readonly ignoreReducedMotion?: boolean
  /** The clock, in milliseconds. Default `performance.now`; tests pass their own. */
  readonly now?: () => number
  /** Called each time the value reaches its goal and the chase comes to rest. */
  readonly onSettled?: () => void
}

/**
 * A value that follows a goal: see {@link chase}. Disposing it stops the value where it is.
 */
export interface Chase<T> extends IDisposable {
  /** Where the value is heading: the last goal set, or the value itself when at rest. */
  readonly goal: T
  /** Whether the value is still moving toward its goal. */
  readonly moving: boolean
  /** Sets a new goal. The value turns toward it from where it is, at the speed it has. */
  set(goal: T): void
  /** Sets the value and the goal at once, without motion, and stops. */
  jump(value: T): void
  /** Stops the value where it is; its goal becomes where it stopped. */
  stop(): void
  /** Sets the value to the goal at once and stops. */
  finish(): void
}

const numberVector: ChaseVector<number> = {
  toArray: value => [value],
  fromArray: values => values[0],
}

const pointVector: ChaseVector<Point> = {
  toArray: value => [value.x, value.y],
  fromArray: values => new Point(values[0], values[1]),
}

/**
 * Makes `target.value` follow a goal with a time constant, one step per frame. Unlike {@link tween},
 * which runs from a start to an end over a fixed time and starts over when given a new end, a chase
 * can be given a new goal at any moment (every wheel tick, every pointer move) and simply turns toward
 * it, without a jolt or a restart.
 *
 * The value is read from the target at each step, so writing the target directly (a drag) moves the
 * chase's starting point too. The chase holds the frame loop only while it moves, and lands exactly on
 * the goal. For a user who prefers reduced motion a new goal is reached at once.
 *
 * ```ts
 * const offset = createVar(0)
 * const scroll = chase(offset, { timeConstant: 80 })
 * canvas.addEventListener("wheel", e => scroll.set(scroll.goal + e.deltaY))
 * ```
 */
export function chase<T>(target: TweenTarget<T>, options?: ChaseOptions<T>): Chase<T> {
  const timeConstant = Math.max(0, options?.timeConstant ?? 100)
  const critical = options?.mode === "critical"
  const precision = options?.precision ?? 0.01
  const scheduler = options?.scheduler ?? defaultScheduler
  const now = options?.now ?? (() => performance.now())
  const vector = (options?.vector ?? defaultVector(target.value)) as ChaseVector<T>

  let goal: T = target.value
  let goalArray: readonly number[] = vector.toArray(goal)
  let velocity: number[] = goalArray.map(() => 0)
  let last = 0
  let release: (() => void) | null = null
  let subscription: IDisposable | null = null
  let disposed = false

  const halt = () => {
    subscription?.dispose()
    subscription = null
    release?.()
    release = null
    for (let i = 0; i < velocity.length; i++) velocity[i] = 0
  }

  const settle = () => {
    halt()
    target.value = goal
    options?.onSettled?.()
  }

  const step = () => {
    const time = now()
    const dt = Math.min(64, Math.max(0, time - last))
    last = time
    if (dt <= 0) {
      return
    }
    const current = vector.toArray(target.value)
    const next: number[] = new Array(current.length)
    let done = true
    if (critical) {
      const omega = 1 / timeConstant
      const decay = Math.exp(-omega * dt)
      for (let i = 0; i < current.length; i++) {
        // The exact solution of x'' = -ω²(x - goal) - 2ωx' over dt, stable for any step.
        const offset = current[i] - goalArray[i]
        const v = velocity[i] ?? 0
        const b = v + omega * offset
        const offsetNext = (offset + b * dt) * decay
        const vNext = (v - omega * b * dt) * decay
        next[i] = goalArray[i] + offsetNext
        velocity[i] = vNext
        if (Math.abs(offsetNext) > precision || Math.abs(vNext) * timeConstant > precision) {
          done = false
        }
      }
    } else {
      const keep = Math.exp(-dt / timeConstant)
      for (let i = 0; i < current.length; i++) {
        const offset = (current[i] - goalArray[i]) * keep
        next[i] = goalArray[i] + offset
        if (Math.abs(offset) > precision) {
          done = false
        }
      }
    }
    if (done) {
      settle()
      return
    }
    target.value = vector.fromArray(next)
  }

  const handle: Chase<T> = {
    get goal() {
      return goal
    },
    get moving() {
      return subscription !== null
    },
    set(next: T) {
      if (disposed) {
        return
      }
      goal = next
      goalArray = vector.toArray(next)
      if (velocity.length !== goalArray.length) {
        velocity = goalArray.map(() => 0)
      }
      if (timeConstant === 0 || (!options?.ignoreReducedMotion && prefersReducedMotion())) {
        settle()
        return
      }
      if (subscription) {
        return
      }
      last = now()
      subscription = scheduler.onUpdate.subscribe(() => {
        try {
          step()
        } catch (error) {
          // A target that throws stops the chase, as a tween that throws stops.
          halt()
          throw error
        }
      })
      release = scheduler.acquireAutoUpdate()
    },
    jump(value: T) {
      halt()
      goal = value
      goalArray = vector.toArray(value)
      target.value = value
    },
    stop() {
      halt()
      goal = target.value
      goalArray = vector.toArray(goal)
    },
    finish() {
      if (subscription) {
        settle()
      }
    },
    dispose() {
      disposed = true
      halt()
    },
  }
  return handle
}

function defaultVector(value: unknown): ChaseVector<unknown> {
  if (typeof value === "number") {
    return numberVector as ChaseVector<unknown>
  }
  if (value instanceof Point) {
    return pointVector as ChaseVector<unknown>
  }
  throw new Error("chase: give a `vector` option to move values that are not numbers or points")
}
