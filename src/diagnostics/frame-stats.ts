import type { IDisposable } from "@tioniq/disposiq"
import { createVar, type Var, type Vary } from "@tioniq/eventiq"
import type { FrameInfo, Scene } from "../scene"

/** Frame statistics over a recent window; see {@link FrameStatsMonitor}. */
export interface FrameStats {
  /** Frames drawn per second over the window; 0 while the scene is idle. */
  readonly fps: number
  /** The average time a frame took to draw, in milliseconds (0 with no frames). */
  readonly frameMs: number
  /** The longest frame in the window, in milliseconds. */
  readonly maxFrameMs: number
  /** Frames drawn since the monitor started. */
  readonly frames: number
  /** The layers drawn again in the window, by name, most often first. */
  readonly redrawnLayers: readonly string[]
}

export interface FrameStatsOptions {
  /** How often {@link FrameStatsMonitor.stats} is updated, in milliseconds. Default 500. */
  readonly interval?: number
  /** The window the figures cover, in milliseconds. Default 1000. */
  readonly window?: number
  /** The clock. Default `performance.now`. */
  readonly now?: () => number
  /** Starts the timer. Default `setInterval`; tests pass their own. */
  readonly setInterval?: (callback: () => void, ms: number) => unknown
  readonly clearInterval?: (handle: unknown) => void
}

const idle: FrameStats = { fps: 0, frameMs: 0, maxFrameMs: 0, frames: 0, redrawnLayers: [] }

/**
 * Collects a scene's {@link Scene.onFrame} into figures for a readout: frames per second, frame time,
 * the slowest frame and which layers redrew. {@link stats} is a variable updated on a timer, not per
 * frame, so it can be shown anywhere (in the page, or in the scene itself) without making frames of its
 * own: an idle scene stays at 0 fps and the variable stops changing.
 *
 * ```ts
 * const monitor = new FrameStatsMonitor(scene)
 * monitor.stats.subscribe(s => (readout.textContent = `${s.fps} fps · ${s.frameMs.toFixed(1)} ms · ${s.redrawnLayers.join(", ")}`))
 * // later: monitor.dispose()
 * ```
 */
export class FrameStatsMonitor implements IDisposable {
  private readonly _stats: Vary<FrameStats> = createVar(idle, sameStats)
  private readonly _frames: { time: number; duration: number; layers: readonly string[] }[] = []
  private readonly _now: () => number
  private readonly _window: number
  private readonly _subscription: IDisposable
  private readonly _timer: unknown
  private readonly _clearInterval: (handle: unknown) => void
  private _count = 0

  constructor(scene: Scene, options?: FrameStatsOptions) {
    this._now = options?.now ?? (() => performance.now())
    this._window = options?.window ?? 1000
    this._subscription = scene.onFrame.subscribe(frame => this._record(frame))
    const setTimer = options?.setInterval ?? ((callback: () => void, ms: number) => globalThis.setInterval(callback, ms))
    this._clearInterval = options?.clearInterval ?? (handle => globalThis.clearInterval(handle as ReturnType<typeof setInterval>))
    this._timer = setTimer(() => this.update(), options?.interval ?? 500)
  }

  /** The latest figures; changes at most once per interval, and only when a figure changed. */
  get stats(): Var<FrameStats> {
    return this._stats
  }

  /** Recomputes {@link stats} now (the timer calls this). */
  update(): void {
    const now = this._now()
    const from = now - this._window
    const frames = this._frames
    while (frames.length > 0 && frames[0].time < from) frames.shift()
    if (frames.length === 0) {
      this._stats.value = { ...idle, frames: this._count }
      return
    }
    let total = 0
    let max = 0
    const layerCounts = new Map<string, number>()
    for (const frame of frames) {
      total += frame.duration
      if (frame.duration > max) max = frame.duration
      for (const layer of frame.layers) layerCounts.set(layer, (layerCounts.get(layer) ?? 0) + 1)
    }
    this._stats.value = {
      fps: Math.round((frames.length * 1000) / this._window),
      frameMs: round(total / frames.length),
      maxFrameMs: round(max),
      frames: this._count,
      redrawnLayers: [...layerCounts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
    }
  }

  dispose(): void {
    this._subscription.dispose()
    this._clearInterval(this._timer)
  }

  private _record(frame: FrameInfo): void {
    this._count++
    this._frames.push({ time: this._now(), duration: frame.time, layers: frame.redrawnLayers })
    // Bounded even if the timer never runs.
    if (this._frames.length > 2000) this._frames.shift()
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function sameStats(a: FrameStats, b: FrameStats): boolean {
  return (
    a.fps === b.fps &&
    a.frameMs === b.frameMs &&
    a.maxFrameMs === b.maxFrameMs &&
    a.frames === b.frames &&
    a.redrawnLayers.length === b.redrawnLayers.length &&
    a.redrawnLayers.every((name, i) => name === b.redrawnLayers[i])
  )
}
