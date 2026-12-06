import { describe, expect, it } from "vitest"
import { DisposableAction } from "@tioniq/disposiq"
import { TimeSlicedQueue } from "./time-sliced-queue"

function createQueue(options?: { hidden?: boolean }) {
  let clock = 0
  const scheduled: (() => void)[] = []
  const queue = new TimeSlicedQueue({
    budgetMs: 10,
    now: () => clock,
    schedule: callback => scheduled.push(callback),
    isHidden: () => options?.hidden ?? false,
  })
  const runScheduled = () => {
    const callbacks = scheduled.splice(0)
    for (const callback of callbacks) callback()
  }
  return {
    queue,
    scheduled,
    runScheduled,
    advance: (ms: number) => (clock += ms),
  }
}

describe("TimeSlicedQueue", () => {
  it("runs tasks synchronously while the burst is within budget", () => {
    const { queue, scheduled, advance } = createQueue()
    const ran: number[] = []
    for (let i = 0; i < 3; i++) {
      queue.run(() => {
        ran.push(i)
        advance(2)
        return new DisposableAction(() => {})
      })
    }
    expect(ran).toEqual([0, 1, 2])
    expect(queue.pendingCount).toBe(0)
    expect(scheduled).toHaveLength(0)
  })

  it("queues the rest of a burst once the budget is spent and drains it in slices, in order", () => {
    const { queue, runScheduled, advance } = createQueue()
    const ran: number[] = []
    for (let i = 0; i < 10; i++) {
      queue.run(() => {
        ran.push(i)
        advance(4)
        return new DisposableAction(() => {})
      })
    }
    // 0, 1, 2 fit in the first 10ms of the burst; everything after is deferred.
    expect(ran).toEqual([0, 1, 2])
    expect(queue.pendingCount).toBe(7)

    runScheduled()
    expect(ran).toEqual([0, 1, 2, 3, 4, 5])

    runScheduled()
    runScheduled()
    expect(ran).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(queue.pendingCount).toBe(0)
  })

  it("skips a task disposed before it ran and disposes the result of one that did", () => {
    const { queue, runScheduled, advance } = createQueue()
    const disposed: string[] = []
    const ran: string[] = []
    const make = (name: string) => () => {
      ran.push(name)
      advance(20)
      return new DisposableAction(() => disposed.push(name))
    }
    const first = queue.run(make("first"))
    const second = queue.run(make("second"))
    const third = queue.run(make("third"))

    second.dispose()
    runScheduled()
    runScheduled()
    expect(ran).toEqual(["first", "third"])

    first.dispose()
    third.dispose()
    expect(disposed).toEqual(["first", "third"])
  })

  it("drains everything at once while the page is hidden", () => {
    const { queue, runScheduled, advance } = createQueue({ hidden: true })
    let count = 0
    for (let i = 0; i < 20; i++) {
      queue.run(() => {
        count++
        advance(5)
        return new DisposableAction(() => {})
      })
    }
    runScheduled()
    expect(count).toBe(20)
    expect(queue.pendingCount).toBe(0)
  })

  it("starts a new burst on the next task", async () => {
    const { queue, advance } = createQueue()
    queue.run(() => {
      advance(50)
      return new DisposableAction(() => {})
    })
    await Promise.resolve()
    let ran = false
    queue.run(() => {
      ran = true
      return new DisposableAction(() => {})
    })
    expect(ran).toBe(true)
  })

  it("runs nothing after it is disposed", () => {
    const { queue, runScheduled, advance } = createQueue()
    let count = 0
    for (let i = 0; i < 5; i++) {
      queue.run(() => {
        count++
        advance(20)
        return new DisposableAction(() => {})
      })
    }
    queue.dispose()
    runScheduled()
    expect(count).toBe(1)
  })
})
