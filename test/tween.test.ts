import { createVar } from "@tioniq/eventiq"
import { describe, expect, it } from "vitest"
import { animationInterpolators } from "../src/animation/interpolator"
import { lerpColor, tween } from "../src/animation/tween"
import { Color } from "../src/color/color"
import { Point } from "../src/geo/point"
import { FrameScheduler } from "../src/update/scheduler"

/** A scheduler driven by hand, with a clock that `advance` moves. */
function manual() {
  let now = 0
  const frames: (() => void)[] = []
  const scheduler = new FrameScheduler({ requestFrame: callback => frames.push(callback) })
  // FrameScheduler.animate reads performance.now; tests move it.
  const realNow = performance.now.bind(performance)
  performance.now = () => now
  return {
    scheduler,
    advance(ms: number) {
      now += ms
      const pending = frames.splice(0)
      for (const frame of pending) frame()
    },
    restore() {
      performance.now = realNow
    },
  }
}

describe("tween", () => {
  it("animates a variable to its target over the duration", () => {
    const clock = manual()
    try {
      const value = createVar(0)
      const seen: number[] = []
      value.subscribeSilent(v => seen.push(v))
      let finished = 0
      const t = tween(value, 100, { duration: 100, scheduler: clock.scheduler, onFinished: () => finished++ })
      expect(t.running).toBe(true)
      clock.advance(50)
      expect(value.value).toBe(50)
      clock.advance(50)
      expect(value.value).toBe(100)
      expect(t.running).toBe(false)
      expect(finished).toBe(1)
      expect(seen).toEqual([50, 100])
      // The loop is released once the tween ends.
      expect(clock.scheduler.holders).toBe(0)
    } finally {
      clock.restore()
    }
  })

  it("eases, and overshooting easings pass the target and land on it", () => {
    const clock = manual()
    try {
      const value = createVar(0)
      const values: number[] = []
      value.subscribeSilent(v => values.push(v))
      tween(value, 10, { duration: 100, easing: animationInterpolators.overshoot, scheduler: clock.scheduler })
      for (let i = 0; i < 10; i++) clock.advance(10)
      expect(Math.max(...values)).toBeGreaterThan(10)
      expect(value.value).toBe(10)
    } finally {
      clock.restore()
    }
  })

  it("takes a plain easing function", () => {
    const clock = manual()
    try {
      const value = createVar(0)
      tween(value, 100, { duration: 100, easing: p => p * p, scheduler: clock.scheduler })
      clock.advance(50)
      expect(value.value).toBe(25)
    } finally {
      clock.restore()
    }
  })

  it("replaces the tween already running on the same target, from where it is", () => {
    const clock = manual()
    try {
      const value = createVar(0)
      let firstFinished = false
      const first = tween(value, 100, {
        duration: 100,
        scheduler: clock.scheduler,
        onFinished: () => (firstFinished = true),
      })
      clock.advance(50)
      const second = tween(value, 0, { duration: 100, scheduler: clock.scheduler })
      expect(first.running).toBe(false)
      clock.advance(50)
      expect(value.value).toBe(25)
      clock.advance(50)
      expect(value.value).toBe(0)
      expect(second.running).toBe(false)
      expect(firstFinished).toBe(false)
    } finally {
      clock.restore()
    }
  })

  it("stops where it is when disposed, and jumps to the end on finish", () => {
    const clock = manual()
    try {
      const a = createVar(0)
      const stopped = tween(a, 100, { duration: 100, scheduler: clock.scheduler })
      clock.advance(30)
      stopped.dispose()
      clock.advance(30)
      expect(a.value).toBe(30)
      const b = createVar(0)
      const finished = tween(b, 100, { duration: 100, scheduler: clock.scheduler })
      finished.finish()
      expect(b.value).toBe(100)
      expect(clock.scheduler.holders).toBe(0)
    } finally {
      clock.restore()
    }
  })

  it("finishes at once with no duration", () => {
    const value = createVar(1)
    const t = tween(value, 5, { duration: 0, scheduler: new FrameScheduler({ requestFrame: () => {} }) })
    expect(value.value).toBe(5)
    expect(t.running).toBe(false)
  })

  it("blends points and colours, and anything with a lerp", () => {
    const clock = manual()
    try {
      const point = createVar(Point.zero)
      tween(point, new Point(10, 20), { duration: 100, scheduler: clock.scheduler })
      const color = createVar(new Color(0, 0, 0))
      tween(color, new Color(200, 100, 50), { duration: 100, scheduler: clock.scheduler })
      const text = { value: "" }
      tween(text, "hello", {
        duration: 100,
        scheduler: clock.scheduler,
        lerp: (_, to, p) => to.slice(0, Math.round(to.length * p)),
      })
      clock.advance(50)
      expect(point.value).toEqual(new Point(5, 10))
      expect(color.value).toEqual(new Color(100, 50, 25))
      expect(text.value).toBe("hel")
    } finally {
      clock.restore()
    }
  })

  it("refuses values it cannot blend without a lerp", () => {
    expect(() => tween({ value: "a" }, "b")).toThrow(/lerp/)
  })

  it("clamps colour progress", () => {
    expect(lerpColor(new Color(0, 0, 0), new Color(10, 10, 10), 1.5)).toEqual(new Color(10, 10, 10))
  })
})
