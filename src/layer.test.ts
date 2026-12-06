import { describe, expect, it, vi } from "vitest"
import { createVar } from "@tioniq/eventiq"
import { Layer } from "./layer"
import { Drawable } from "./drawable"
import type { Surface } from "./surface"
import type { PointerActionEvent } from "./input/pointer-action-event"

class HandlerDrawable extends Drawable {
  calls = 0

  constructor(private readonly _onAction: () => boolean = () => false) {
    super()
  }

  override draw(): void {}

  override handleMouseAction(): boolean {
    this.calls++
    return this._onAction()
  }
}

function createLayer(): Layer {
  return new Layer({} as Surface, {} as CanvasRenderingContext2D, "test")
}

const action = {} as PointerActionEvent

describe("Layer.handleMouseAction", () => {
  it("survives a handler that removes several components below it", () => {
    const layer = createLayer()
    const below = new HandlerDrawable()
    layer.addComponent(below, 1)
    const overlays = Array.from({ length: 7 }, () => new HandlerDrawable())
    const overlaysDisposable = layer.addComponents(overlays, 4)
    const tracker = new HandlerDrawable(() => {
      overlaysDisposable.dispose()
      return false
    })
    layer.addComponent(tracker, 1000)

    expect(() => layer.handleMouseAction(action)).not.toThrow()
    expect(tracker.calls).toBe(1)
    expect(overlays.every(o => o.calls === 0)).toBe(true)
    expect(below.calls).toBe(1)
  })

  it("does not pass the action to a component added during the walk", () => {
    const layer = createLayer()
    const added = new HandlerDrawable()
    const top = new HandlerDrawable(() => {
      layer.addComponent(added, 0)
      return false
    })
    layer.addComponent(top, 10)

    layer.handleMouseAction(action)
    expect(added.calls).toBe(0)
  })

  it("stops at the first component that handles the action", () => {
    const layer = createLayer()
    const below = new HandlerDrawable()
    layer.addComponent(below, 1)
    layer.addComponent(new HandlerDrawable(() => true), 2)

    expect(layer.handleMouseAction(action)).toBe(true)
    expect(below.calls).toBe(0)
  })
})

describe("Layer component bookkeeping", () => {
  it("removes many components in one pass with one invalidation", () => {
    const layer = createLayer()
    const keep = new HandlerDrawable()
    layer.addComponent(keep)
    const many = Array.from({ length: 20000 }, () => new HandlerDrawable())
    const disposable = layer.addComponents(many)
    let invalidations = 0
    layer.onInvalidate.subscribe(() => invalidations++)
    disposable.dispose()
    expect(invalidations).toBe(1)
    let calls = 0
    keep.handleMouseAction = () => {
      calls++
      return false
    }
    layer.handleMouseAction(action)
    expect(calls).toBe(1)
  })

  it("removes a single component by item", () => {
    const layer = createLayer()
    const a = new HandlerDrawable()
    const b = new HandlerDrawable()
    layer.addComponent(a)
    layer.addComponent(b)
    layer.removeComponent(a)
    layer.handleMouseAction(action)
    expect(a.calls).toBe(0)
    expect(b.calls).toBe(1)
  })
})

describe("Layer order variables", () => {
  it("walks components in their current order after many order changes, sorting once", () => {
    const layer = createLayer()
    const walked: number[] = []
    const orders = Array.from({ length: 50 }, () => createVar(0))
    orders.forEach((order, i) => {
      const drawable = new HandlerDrawable(() => {
        walked.push(i)
        return false
      })
      layer.addComponent(drawable, order)
    })
    const sort = vi.spyOn(Array.prototype, "sort")
    // Lift every even component above the rest, as a selection lifts its chain.
    orders.forEach((order, i) => {
      if (i % 2 === 0) order.value = 1
    })
    layer.handleMouseAction(action)
    expect(sort).toHaveBeenCalledTimes(1)
    sort.mockRestore()
    const evens = Array.from({ length: 25 }, (_, k) => 48 - 2 * k)
    const odds = Array.from({ length: 25 }, (_, k) => 49 - 2 * k)
    // Topmost first: the lifted ones, each group in the order they were added, reversed.
    expect(walked).toEqual([...evens, ...odds])
  })

  it("inserts a new component by order after pending order changes", () => {
    const layer = createLayer()
    const walked: string[] = []
    const make = (name: string) =>
      new HandlerDrawable(() => {
        walked.push(name)
        return false
      })
    const a = createVar(0)
    layer.addComponent(make("a"), a)
    layer.addComponent(make("b"), 1)
    a.value = 2
    layer.addComponent(make("c"), 1.5)
    layer.handleMouseAction(action)
    expect(walked).toEqual(["a", "c", "b"])
  })
})
