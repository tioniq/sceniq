import { describe, expect, it } from "vitest"
import { SharedLoads } from "./shared-loads"

/** The value of the priority a load was started with; fails the test when it got none. */
function priorityOf(priority: (() => number) | null): number {
  if (!priority) {
    throw new Error("The load was started with no priority")
  }
  return priority()
}

/** A load that finishes when told to and records whether it was aborted. */
function controllable() {
  let resolve!: (value: string) => void
  let starts = 0
  let abortedWith: unknown 
  const start = (signal: AbortSignal) => {
    starts++
    return new Promise<string>((res, rej) => {
      resolve = res
      signal.addEventListener("abort", () => {
        abortedWith = signal.reason
        rej(signal.reason)
      })
    })
  }
  return {
    start,
    finish: (value: string) => resolve(value),
    get starts() {
      return starts
    },
    get abortedWith() {
      return abortedWith
    },
  }
}

describe("SharedLoads", () => {
  it("starts one load for callers of the same key and gives them all its result", async () => {
    const loads = new SharedLoads<string>()
    const load = controllable()
    const a = loads.load("k", undefined, null, load.start)
    const b = loads.load("k", undefined, null, load.start)
    expect(load.starts).toBe(1)
    load.finish("picture")
    await expect(a).resolves.toBe("picture")
    await expect(b).resolves.toBe("picture")
    expect(loads.size).toBe(0)
  })

  it("keeps the load going for the others when the caller that started it aborts", async () => {
    const loads = new SharedLoads<string>()
    const load = controllable()
    const first = new AbortController()
    const a = loads.load("k", first.signal, null, load.start)
    const b = loads.load("k", new AbortController().signal, null, load.start)
    first.abort(new Error("view gone"))
    await expect(a).rejects.toThrow("view gone")
    expect(load.abortedWith).toBeUndefined()
    load.finish("picture")
    await expect(b).resolves.toBe("picture")
  })

  it("aborts the load once every caller has aborted, and a later caller starts afresh", async () => {
    const loads = new SharedLoads<string>()
    const load = controllable()
    const first = new AbortController()
    const second = new AbortController()
    const a = loads.load("k", first.signal, null, load.start)
    const b = loads.load("k", second.signal, null, load.start)
    first.abort(new Error("one"))
    second.abort(new Error("two"))
    await expect(a).rejects.toThrow("one")
    await expect(b).rejects.toThrow("two")
    expect((load.abortedWith as Error).message).toBe("two")
    expect(loads.size).toBe(0)

    const again = controllable()
    const c = loads.load("k", undefined, null, again.start)
    expect(again.starts).toBe(1)
    again.finish("fresh")
    await expect(c).resolves.toBe("fresh")
  })

  it("rejects a caller whose signal is already aborted without starting a load", async () => {
    const loads = new SharedLoads<string>()
    const load = controllable()
    const controller = new AbortController()
    controller.abort(new Error("too late"))
    await expect(loads.load("k", controller.signal, null, load.start)).rejects.toThrow("too late")
    expect(load.starts).toBe(0)
    expect(loads.size).toBe(0)
  })

  it("passes a failed load's error to every caller", async () => {
    const loads = new SharedLoads<string>()
    const a = loads.load("k", undefined, null, () => Promise.reject(new Error("403")))
    const b = loads.load("k", undefined, null, () => Promise.reject(new Error("unused")))
    await expect(a).rejects.toThrow("403")
    await expect(b).rejects.toThrow("403")
    expect(loads.size).toBe(0)
  })

  it("gives the load the lowest priority of the callers still waiting", () => {
    const loads = new SharedLoads<string>()
    let loadPriority: (() => number) | null = null
    const start = (_: AbortSignal, priority: (() => number) | null) => {
      loadPriority = priority
      return new Promise<string>(() => {})
    }
    const far = new AbortController()
    loads.load("k", far.signal, () => 5, start).catch(() => {})
    expect(priorityOf(loadPriority)).toBe(5)
    loads.load("k", undefined, () => 1, start)
    expect(priorityOf(loadPriority)).toBe(1)
    loads.load("k", new AbortController().signal, () => 3, start)
    expect(priorityOf(loadPriority)).toBe(1)
    far.abort(new Error("gone"))
    expect(priorityOf(loadPriority)).toBe(1)
  })

  it("forgets the priority of a caller that has left", async () => {
    const loads = new SharedLoads<string>()
    let loadPriority: (() => number) | null = null
    const start = (_: AbortSignal, priority: (() => number) | null) => {
      loadPriority = priority
      return new Promise<string>(() => {})
    }
    const near = new AbortController()
    const a = loads.load("k", near.signal, () => 0, start)
    loads.load("k", undefined, () => 7, start)
    near.abort(new Error("gone"))
    await expect(a).rejects.toThrow("gone")
    expect(priorityOf(loadPriority)).toBe(7)
  })

  it("puts the load first once a caller that wants it at once joins", () => {
    const loads = new SharedLoads<string>()
    let loadPriority: (() => number) | null = null
    const start = (_: AbortSignal, priority: (() => number) | null) => {
      loadPriority = priority
      return new Promise<string>(() => {})
    }
    loads.load("k", undefined, () => 4, start)
    loads.load("k", undefined, null, start)
    expect(priorityOf(loadPriority)).toBe(-Infinity)
  })

  it("starts at once, with no priority, for a first caller that has none", () => {
    const loads = new SharedLoads<string>()
    let started: (() => number) | null | undefined
    loads.load("k", undefined, null, (_, priority) => {
      started = priority
      return new Promise<string>(() => {})
    })
    expect(started).toBeNull()
  })
})
