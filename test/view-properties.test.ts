import { createVar } from "@tioniq/eventiq"
import { describe, expect, it, vi } from "vitest"
import { View } from "../src/view"

describe("View properties", () => {
  it("plain values and setters mark the view changed without a variable, and a variable read later starts from the value", () => {
    const view = new View({ rotation: 0.5, alpha: 3 })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    view.rotation = 1
    view.scale = 2
    view.hittable = false
    view.hoverCursor = "pointer"
    view.alpha = -1
    expect(changed).toHaveBeenCalledTimes(5)
    view.rotation = 1
    expect(changed).toHaveBeenCalledTimes(5)
    expect(view.rotation.value).toBe(1)
    expect(view.alpha.value).toBe(0)
    ;(view.rotation as unknown as { value: number }).value = 2
    expect(changed).toHaveBeenCalledTimes(6)
  })

  it("clamps a bound alpha like a set one, and follows bound variables", () => {
    const alpha = createVar(2)
    const rotation = createVar(0)
    const view = new View({ alpha, rotation })
    const changed = vi.fn()
    view.onChanged.subscribe(changed)
    expect(view.alpha.value).toBe(1)
    rotation.value = 0.25
    expect(changed).toHaveBeenCalledTimes(1)
    expect(view.rotation.value).toBe(0.25)
  })
})
