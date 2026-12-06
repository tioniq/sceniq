interface PendingLoad<T> {
  promise: Promise<T>
  readonly controller: AbortController
  waiting: number
  /** The priorities of the callers waiting that have one (see `load`). */
  readonly priorities: (() => number)[]
  /** Callers waiting with no priority: they want the load at once. */
  urgent: number
}

/**
 * One load per key however many callers ask for it. Each caller passes its own signal, and the load
 * itself is aborted only once every caller still waiting for it has aborted, so a view that goes
 * away does not take the picture from another view showing the same image.
 */
export class SharedLoads<T> {
  private readonly _pending = new Map<string, PendingLoad<T>>()

  /** Loads under way. */
  get size(): number {
    return this._pending.size
  }

  /**
   * The load for `key`, started with `start` unless one is already under way. An abort of `signal`
   * rejects this caller with the signal's reason.
   *
   * `priority` (lower sooner, see ImageViewOptions.loadPriority) is this caller's. `start` gets the
   * load's: the lowest of the callers still waiting, and lower than any once a caller with none (one
   * that wants it at once) joins; null when the caller that started it had none, so it runs at once.
   */
  load(
    key: string,
    signal: AbortSignal | undefined,
    priority: (() => number) | null,
    start: (signal: AbortSignal, priority: (() => number) | null) => Promise<T>
  ): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(signal.reason)
    }
    let entry = this._pending.get(key)
    if (!entry) {
      const controller = new AbortController()
      const waiters: Omit<PendingLoad<T>, "promise"> = {
        controller,
        waiting: 0,
        priorities: [],
        urgent: 0,
      }
      const loadPriority = priority ? () => (waiters.urgent > 0 ? -Infinity : lowest(waiters.priorities)) : null
      const promise = start(controller.signal, loadPriority).finally(() => {
        if (this._pending.get(key) === created) {
          this._pending.delete(key)
        }
      })
      // The same object as `waiters`, now with its promise, so loadPriority follows its callers.
      const created: PendingLoad<T> = Object.assign(waiters, { promise })
      // Every caller handles the outcome itself; this keeps a load all of them have left from
      // surfacing as an unhandled rejection.
      created.promise.catch(() => {})
      this._pending.set(key, created)
      entry = created
    }
    const pending = entry
    pending.waiting++
    if (priority) {
      pending.priorities.push(priority)
    } else {
      pending.urgent++
    }
    return new Promise<T>((resolve, reject) => {
      let settled = false
      const leave = () => {
        settled = true
        pending.waiting--
        if (priority) {
          pending.priorities.splice(pending.priorities.indexOf(priority), 1)
        } else {
          pending.urgent--
        }
        signal?.removeEventListener("abort", onAbort)
      }
      const onAbort = () => {
        if (settled) {
          return
        }
        leave()
        if (pending.waiting === 0) {
          if (this._pending.get(key) === pending) {
            this._pending.delete(key)
          }
          pending.controller.abort(signal?.reason)
        }
        reject(signal?.reason)
      }
      signal?.addEventListener("abort", onAbort, { once: true })
      pending.promise.then(
        value => {
          if (!settled) {
            leave()
            resolve(value)
          }
        },
        error => {
          if (!settled) {
            leave()
            reject(error)
          }
        }
      )
    })
  }
}

function lowest(priorities: readonly (() => number)[]): number {
  let result = Infinity
  for (const priority of priorities) {
    result = Math.min(result, priority())
  }
  return result
}
