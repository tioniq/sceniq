import { describe, expect, it } from "vitest"
import { acquireImageLoadSlot, imageLoadQueueSize, MAX_ACTIVE_IMAGE_LOADS } from "./image-load-queue"

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

/** Takes every slot and hands back the functions that free them. */
async function fillSlots(): Promise<(() => void)[]> {
  return Promise.all(Array.from({ length: MAX_ACTIVE_IMAGE_LOADS }, () => acquireImageLoadSlot(() => 0)))
}

describe("image load queue", () => {
  it("runs at most the slot count at once and starts the next when one frees up", async () => {
    const releases = await fillSlots()
    let started = false
    const next = acquireImageLoadSlot(() => 0).then(release => {
      started = true
      return release
    })
    await flush()
    expect(started).toBe(false)
    expect(imageLoadQueueSize()).toEqual({ active: MAX_ACTIVE_IMAGE_LOADS, waiting: 1 })

    releases[0]()
    const release = await next
    expect(started).toBe(true)

    release()
    for (const r of releases.slice(1)) r()
    expect(imageLoadQueueSize()).toEqual({ active: 0, waiting: 0 })
  })

  it("gives a free slot to the lowest priority as it is when the slot frees up", async () => {
    const releases = await fillSlots()
    const order: string[] = []
    let farPriority = 1
    const wait = (name: string, priority: () => number) =>
      acquireImageLoadSlot(priority).then(release => {
        order.push(name)
        release()
      })
    const loads = [wait("far", () => farPriority), wait("near", () => 0.5), wait("hidden", () => Infinity)]
    // The camera moves to the far screen before any slot frees up.
    farPriority = 0
    for (const r of releases) r()
    await Promise.all(loads)
    expect(order).toEqual(["far", "near", "hidden"])
  })

  it("keeps the asking order among equal priorities", async () => {
    const releases = await fillSlots()
    const order: number[] = []
    const loads = [1, 2, 3].map(n =>
      acquireImageLoadSlot(() => 1).then(release => {
        order.push(n)
        release()
      })
    )
    for (const r of releases) r()
    await Promise.all(loads)
    expect(order).toEqual([1, 2, 3])
  })

  it("drops a waiting load that is aborted, rejecting with the signal's reason", async () => {
    const releases = await fillSlots()
    const controller = new AbortController()
    const aborted = acquireImageLoadSlot(() => 0, controller.signal)
    controller.abort(new Error("gone"))
    await expect(aborted).rejects.toThrow("gone")
    expect(imageLoadQueueSize().waiting).toBe(0)

    for (const r of releases) r()
    expect(imageLoadQueueSize()).toEqual({ active: 0, waiting: 0 })
  })

  it("puts a load whose priority throws last instead of stalling the queue", async () => {
    const releases = await fillSlots()
    const order: string[] = []
    const wait = (name: string, priority: () => number) =>
      acquireImageLoadSlot(priority).then(release => {
        order.push(name)
        release()
      })
    const loads = [
      wait("broken", () => {
        throw new Error("no tile")
      }),
      wait("ok", () => 2),
    ]
    const warn = console.warn
    console.warn = () => {}
    try {
      for (const r of releases) r()
      await Promise.all(loads)
    } finally {
      console.warn = warn
    }
    expect(order).toEqual(["ok", "broken"])
    expect(imageLoadQueueSize()).toEqual({ active: 0, waiting: 0 })
  })

  it("reads a waiting load's priority once for slots freed in quick succession", async () => {
    const releases = await fillSlots()
    const reads = [0, 0, 0]
    const loads = reads.map((_, i) =>
      acquireImageLoadSlot(() => {
        reads[i]++
        return i
      }).then(release => release)
    )
    for (const r of releases) r()
    const started = await Promise.all(loads)
    expect(reads).toEqual([1, 1, 1])
    for (const r of started) r()
    expect(imageLoadQueueSize()).toEqual({ active: 0, waiting: 0 })
  })

  it("frees a slot once however many times its release is called", async () => {
    const release = await acquireImageLoadSlot(() => 0)
    release()
    release()
    expect(imageLoadQueueSize()).toEqual({ active: 0, waiting: 0 })
  })
})
