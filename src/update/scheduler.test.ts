import { afterEach, describe, expect, it, vi } from "vitest"
import { Surface } from "../surface"
import { FrameScheduler } from "./scheduler"

/** A scheduler whose frames the test runs by hand, with its own clock. */
function manualScheduler() {
  let frames: (() => void)[] = []
  const clock = { now: 1000 }
  const scheduler = new FrameScheduler({
    requestFrame: callback => {
      frames.push(callback)
    },
  })
  const flushFrame = (advanceMs: number) => {
    clock.now += advanceMs
    const due = frames
    frames = []
    for (const callback of due) callback()
  }
  return { scheduler, clock, flushFrame, pending: () => frames.length }
}

describe("FrameScheduler holders", () => {
  it("keeps the loop while any holder remains, and stops when the last releases", () => {
    const { scheduler, flushFrame, pending } = manualScheduler()
    let ticks = 0
    scheduler.onUpdate.subscribe(() => ticks++)
    const releaseA = scheduler.acquireAutoUpdate()
    const releaseB = scheduler.acquireAutoUpdate()
    flushFrame(16)
    flushFrame(16)
    expect(ticks).toBe(2)
    releaseA()
    releaseA()
    expect(scheduler.holders).toBe(1)
    flushFrame(16)
    expect(ticks).toBe(3)
    expect(pending()).toBe(1)
    releaseB()
    flushFrame(16)
    expect(ticks).toBe(4)
    expect(pending()).toBe(0)
    expect(scheduler.autoUpdate).toBe(false)
  })

  it("runs scheduled actions once, in the next frame", () => {
    const { scheduler, flushFrame } = manualScheduler()
    const calls: string[] = []
    scheduler.scheduleUpdate(() => calls.push("a"))
    scheduler.scheduleUpdate(() => calls.push("b"))
    expect(calls).toEqual([])
    flushFrame(16)
    flushFrame(16)
    expect(calls).toEqual(["a", "b"])
  })

  it("touches no requestAnimationFrame until a frame is needed", () => {
    expect(() => new FrameScheduler()).not.toThrow()
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("animations", () => {
  it("let two overlapping animations both run to their end", () => {
    const { scheduler, clock, flushFrame } = manualScheduler()
    const short: number[] = []
    const long: number[] = []
    let shortDone = false
    let longDone = false
    const now = () => clock.now
    scheduler.animate(p => short.push(p), { duration: 100, now, onFinished: () => (shortDone = true) })
    scheduler.animate(p => long.push(p), { duration: 300, now, onFinished: () => (longDone = true) })
    for (let i = 0; i < 30 && !(shortDone && longDone); i++) flushFrame(16)
    expect(shortDone).toBe(true)
    expect(longDone).toBe(true)
    expect(short[short.length - 1]).toBe(1)
    expect(long[long.length - 1]).toBe(1)
    expect(scheduler.holders).toBe(0)
  })

  it("stop early when disposed, releasing the loop", () => {
    const { scheduler, clock, flushFrame } = manualScheduler()
    let calls = 0
    const animation = scheduler.animate(() => calls++, { duration: 1000, now: () => clock.now })
    flushFrame(16)
    animation.dispose()
    flushFrame(16)
    expect(calls).toBe(2)
    expect(scheduler.holders).toBe(0)
  })

  it("Surface.animate runs on the surface's scheduler", () => {
    const { scheduler, clock, flushFrame } = manualScheduler()
    vi.spyOn(performance, "now").mockImplementation(() => clock.now)
    const values: number[] = []
    let done = false
    const fakeSurface = { _scheduler: scheduler } as unknown as Surface
    Surface.prototype.animate.call(fakeSurface, p => values.push(p), { time: 100, onFinished: () => (done = true) })
    for (let i = 0; i < 10 && !done; i++) flushFrame(16)
    expect(done).toBe(true)
    expect(values[values.length - 1]).toBe(1)
    expect(scheduler.holders).toBe(0)
  })
})
