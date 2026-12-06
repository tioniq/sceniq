import { createVar } from "@tioniq/eventiq"
import { afterEach, describe, expect, it, vi } from "vitest"
import { chase } from "../src/animation/chase"
import { Point } from "../src/geo/point"
import { FrameScheduler } from "../src/update/scheduler"

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A scheduler driven by hand, on a clock driven by hand. */
function clock() {
  let time = 0
  let frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  const frame = (ms = 16) => {
    time += ms
    const due = frames
    frames = []
    for (const run of due) run()
  }
  return { scheduler, now: () => time, frame }
}

describe("chase", () => {
  it("approaches the goal exponentially and lands on it exactly", () => {
    const c = clock()
    const value = createVar(0)
    const handle = chase(value, { timeConstant: 100, scheduler: c.scheduler, now: c.now })
    handle.set(100)
    expect(handle.moving).toBe(true)
    expect(c.scheduler.holders).toBe(1)
    c.frame(100)
    // A step counts 64 ms at most (a stalled tab does not jump): 1 - e^-0.64, about 47% of the way.
    expect(value.value).toBeGreaterThan(40)
    expect(value.value).toBeLessThan(100)
    for (let i = 0; i < 200 && handle.moving; i++) c.frame()
    expect(value.value).toBe(100)
    expect(handle.moving).toBe(false)
    expect(c.scheduler.holders).toBe(0)
  })

  it("turns toward a new goal from where it is, without starting over", () => {
    const c = clock()
    const value = createVar(0)
    const handle = chase(value, { timeConstant: 100, scheduler: c.scheduler, now: c.now })
    handle.set(100)
    c.frame()
    c.frame()
    const midway = value.value
    handle.set(200)
    c.frame()
    // Continues from the midway value; a restart would have gone back toward 0.
    expect(value.value).toBeGreaterThan(midway)
    expect(handle.goal).toBe(200)
    for (let i = 0; i < 300 && handle.moving; i++) c.frame()
    expect(value.value).toBe(200)
  })

  it("in critical mode keeps its speed across a new goal and never overshoots", () => {
    const c = clock()
    const value = createVar(0)
    const handle = chase(value, { timeConstant: 60, mode: "critical", scheduler: c.scheduler, now: c.now })
    handle.set(100)
    const values: number[] = []
    for (let i = 0; i < 5; i++) {
      c.frame()
      values.push(value.value)
    }
    // Starts from rest: the second step is larger than the first.
    expect(values[1] - values[0]).toBeGreaterThan(values[0])
    const speed = values[4] - values[3]
    handle.set(120)
    c.frame()
    // The step after the new goal is about as large as the one before: no jolt.
    expect(Math.abs(value.value - values[4] - speed)).toBeLessThan(speed * 0.5)
    let max = 0
    for (let i = 0; i < 400 && handle.moving; i++) {
      c.frame()
      max = Math.max(max, value.value)
    }
    expect(max).toBeLessThanOrEqual(120)
    expect(value.value).toBe(120)
    expect(c.scheduler.holders).toBe(0)
  })

  it("moves points, and other values through a vector", () => {
    const c = clock()
    const point = createVar(Point.zero)
    const handle = chase(point, { scheduler: c.scheduler, now: c.now })
    handle.set(new Point(10, -10))
    for (let i = 0; i < 100 && handle.moving; i++) c.frame()
    expect(point.value.equals(new Point(10, -10))).toBe(true)

    const range = createVar({ start: 0, end: 10 })
    const ranges = chase(range, {
      scheduler: c.scheduler,
      now: c.now,
      vector: { toArray: r => [r.start, r.end], fromArray: ([start, end]) => ({ start, end }) },
    })
    ranges.set({ start: 5, end: 50 })
    c.frame()
    expect(range.value.start).toBeGreaterThan(0)
    expect(range.value.end).toBeGreaterThan(10)
    for (let i = 0; i < 100 && ranges.moving; i++) c.frame()
    expect(range.value).toEqual({ start: 5, end: 50 })
    expect(() => chase(createVar("text"), { scheduler: c.scheduler })).toThrow(/vector/)
  })

  it("follows the target written from outside", () => {
    const c = clock()
    const value = createVar(0)
    const handle = chase(value, { scheduler: c.scheduler, now: c.now })
    handle.set(100)
    c.frame()
    value.value = 90
    c.frame()
    expect(value.value).toBeGreaterThan(90)
  })

  it("stops, finishes, jumps and disposes", () => {
    const c = clock()
    const value = createVar(0)
    const settled = vi.fn()
    const handle = chase(value, { scheduler: c.scheduler, now: c.now, onSettled: settled })
    handle.set(100)
    c.frame()
    handle.stop()
    const stopped = value.value
    expect(handle.goal).toBe(stopped)
    expect(c.scheduler.holders).toBe(0)
    c.frame()
    expect(value.value).toBe(stopped)

    handle.set(50)
    handle.finish()
    expect(value.value).toBe(50)
    expect(settled).toHaveBeenCalledTimes(1)

    handle.jump(7)
    expect(value.value).toBe(7)
    expect(handle.moving).toBe(false)

    handle.set(70)
    handle.dispose()
    expect(c.scheduler.holders).toBe(0)
    handle.set(80)
    expect(handle.moving).toBe(false)
  })

  it("jumps for a user who prefers reduced motion, unless told to ignore it", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion") }))
    const c = clock()
    const value = createVar(0)
    chase(value, { scheduler: c.scheduler, now: c.now }).set(10)
    expect(value.value).toBe(10)
    expect(c.scheduler.holders).toBe(0)
    const other = createVar(0)
    chase(other, { scheduler: c.scheduler, now: c.now, ignoreReducedMotion: true }).set(10)
    expect(other.value).toBe(0)
    expect(c.scheduler.holders).toBe(1)
  })
})
