/**
 * Downloads running at once for images that carry a priority. Browsers open six connections per
 * host over HTTP/1.1 (the screenshot bucket); twice that keeps a few waiting inside the browser, so
 * a connection that frees up starts the next download at once instead of waiting for a busy main
 * thread to ask for it, while a camera move still reorders all but those few.
 */
export const MAX_ACTIVE_IMAGE_LOADS = 12

/**
 * How long a priority read stays good. Each free slot compares every waiting load, and reading a
 * priority asks the camera; this keeps that to one read per load per stretch, a few per second.
 */
const PRIORITY_READ_MS = 100

interface WaitingLoad {
  readonly priority: () => number
  readonly start: () => void
  /** The priority as last read, and when. */
  read: number
  readAt: number
}

const waiting: WaitingLoad[] = []
let active = 0

/**
 * Resolves once one of the shared download slots is free for this image, and hands back the
 * function that frees it again. Free slots go to the lowest `priority`, read again when a slot frees
 * up (at most every PRIORITY_READ_MS), so the order can follow the camera. An abort while waiting
 * rejects with the signal's reason.
 */
export function acquireImageLoadSlot(priority: () => number, signal?: AbortSignal): Promise<() => void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }
    const onAbort = () => {
      const index = waiting.indexOf(entry)
      if (index >= 0) {
        waiting.splice(index, 1)
      }
      reject(signal!.reason)
    }
    const entry: WaitingLoad = {
      priority,
      read: 0,
      readAt: -Infinity,
      start: () => {
        signal?.removeEventListener("abort", onAbort)
        let released = false
        resolve(() => {
          if (released) {
            return
          }
          released = true
          active--
          pump()
        })
      },
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    waiting.push(entry)
    pump()
  })
}

function pump(): void {
  while (active < MAX_ACTIVE_IMAGE_LOADS && waiting.length > 0) {
    const now = performance.now()
    let bestIndex = 0
    let bestPriority = Infinity
    for (let i = 0; i < waiting.length; i++) {
      const entry = waiting[i]
      if (now - entry.readAt >= PRIORITY_READ_MS) {
        entry.read = readPriority(entry)
        entry.readAt = now
      }
      const value = entry.read
      // Strictly lower, so equal priorities keep the order they were asked in.
      if (value < bestPriority) {
        bestPriority = value
        bestIndex = i
      }
    }
    const [entry] = waiting.splice(bestIndex, 1)
    active++
    entry.start()
  }
}

/** A priority that cannot be read goes last rather than stalling every load behind it. */
function readPriority(load: WaitingLoad): number {
  try {
    const value = load.priority()
    return Number.isNaN(value) ? Infinity : value
  } catch (e) {
    console.warn("Image load priority failed", e)
    return Infinity
  }
}

/** For tests: how many loads hold a slot and how many wait for one. */
export function imageLoadQueueSize(): { active: number; waiting: number } {
  return { active, waiting: waiting.length }
}
