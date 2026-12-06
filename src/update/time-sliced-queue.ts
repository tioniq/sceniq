import { DisposableAction, type Disposiq, type IDisposable } from "@tioniq/disposiq"

export interface TimeSlicedQueueOptions {
  /** Longest stretch of queued work run without yielding to the browser. */
  budgetMs?: number
  now?: () => number
  schedule?: (callback: () => void) => void
  /** While true the queue drains in one go: there is no frame to keep responsive. */
  isHidden?: () => boolean
}

interface Entry {
  task: (() => IDisposable) | null
  result: IDisposable | null
}

/**
 * Runs view-building tasks so that one synchronous burst never blocks the main thread for longer
 * than `budgetMs`. A task runs immediately while the current burst is within budget (small updates
 * look exactly as before); once the budget is spent, the rest of the burst is queued and drained in
 * budget-sized slices on later tasks, in FIFO order.
 */
export class TimeSlicedQueue implements IDisposable {
  private readonly _budgetMs: number
  private readonly _now: () => number
  private readonly _schedule: (callback: () => void) => void
  private readonly _isHidden: () => boolean
  private _pending: Entry[] = []
  private _head = 0
  private _burstStart: number | null = null
  private _drainScheduled = false
  private _disposed = false

  constructor(options?: TimeSlicedQueueOptions) {
    this._budgetMs = options?.budgetMs ?? 12
    this._now = options?.now ?? (() => performance.now())
    this._schedule = options?.schedule ?? (callback => setTimeout(callback, 0))
    this._isHidden =
      options?.isHidden ?? (() => typeof document !== "undefined" && document.visibilityState === "hidden")
  }

  get pendingCount(): number {
    return this._pending.length - this._head
  }

  run(task: () => IDisposable): Disposiq {
    const entry: Entry = { task, result: null }
    if (this.pendingCount === 0 && this._withinBurstBudget()) {
      this._execute(entry)
    } else {
      this._pending.push(entry)
      this._scheduleDrain()
    }
    return new DisposableAction(() => {
      entry.task = null
      const result = entry.result
      entry.result = null
      result?.dispose()
    })
  }

  dispose(): void {
    this._disposed = true
    this._pending = []
    this._head = 0
  }

  private _withinBurstBudget(): boolean {
    const now = this._now()
    if (this._burstStart === null) {
      this._burstStart = now
      queueMicrotask(() => {
        this._burstStart = null
      })
    }
    return now - this._burstStart < this._budgetMs
  }

  private _scheduleDrain(): void {
    if (this._drainScheduled || this._disposed) {
      return
    }
    this._drainScheduled = true
    this._schedule(() => {
      this._drainScheduled = false
      this._drain()
    })
  }

  private _drain(): void {
    if (this._disposed) {
      return
    }
    const start = this._now()
    const unlimited = this._isHidden()
    while (this._head < this._pending.length) {
      const entry = this._pending[this._head++]
      this._execute(entry)
      if (!unlimited && this._now() - start >= this._budgetMs) {
        break
      }
    }
    if (this._head >= this._pending.length) {
      this._pending = []
      this._head = 0
      return
    }
    this._scheduleDrain()
  }

  private _execute(entry: Entry): void {
    const task = entry.task
    if (!task) {
      return
    }
    entry.task = null
    entry.result = task()
  }
}
