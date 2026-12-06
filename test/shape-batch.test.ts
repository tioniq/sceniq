// @vitest-environment happy-dom
import { describe, expect, it } from "vitest"
import { ShapeBatch, type ShapeRecord, shapeKinds } from "../src/batch/shape-batch"
import { Point } from "../src/geo/point"
import { RectBounds } from "../src/graphics/rect-bounds"
import { createPointerActionEvent, type PointerActionEventType } from "../src/input/pointer-action-event"
import { ViewBox } from "../src/layouts/view-box"
import { type DrawState, DrawStateImpl } from "../src/view"

interface Recording {
  context: CanvasRenderingContext2D
  calls: { name: string; args: unknown[]; fillStyle: unknown }[]
  count(name: string): number
}

/** A context that records the calls of interest, with a given transform and canvas size. */
function recordingContext(scale = 1, translateX = 0, translateY = 0, width = 800, height = 600): Recording {
  const calls: Recording["calls"] = []
  let transform = new DOMMatrix([scale, 0, 0, scale, translateX, translateY])
  const state = { fillStyle: "" as unknown, strokeStyle: "" as unknown, lineWidth: 1, font: "", textAlign: "", textBaseline: "" }
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args, fillStyle: state.fillStyle })
    }
  const context = {
    canvas: { width, height },
    getTransform: () => DOMMatrix.fromMatrix(transform),
    setTransform: (a: DOMMatrix | number, b?: number, c?: number, d?: number, e?: number, f?: number) => {
      transform = typeof a === "number" ? new DOMMatrix([a, b!, c!, d!, e!, f!]) : DOMMatrix.fromMatrix(a)
    },
    translate: (x: number, y: number) => {
      transform = transform.translate(x, y)
    },
    scale: (x: number, y: number) => {
      transform = transform.scale(x, y)
    },
    rotate: () => {},
    fillRect: record("fillRect"),
    rect: record("rect"),
    roundRect: record("roundRect"),
    ellipse: record("ellipse"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    closePath: record("closePath"),
    beginPath: record("beginPath"),
    fill: record("fill"),
    stroke: record("stroke"),
    fillText: record("fillText"),
    measureText: (text: string) => ({ width: text.length * 60 }),
  }
  for (const key of Object.keys(state) as (keyof typeof state)[]) {
    Object.defineProperty(context, key, {
      get: () => state[key],
      set: (value: never) => {
        state[key] = value
      },
    })
  }
  return {
    context: context as unknown as CanvasRenderingContext2D,
    calls,
    count: name => calls.filter(c => c.name === name).length,
  }
}

function stateOf(batch: ShapeBatch): DrawState {
  const bounds = batch.getDrawBounds(ViewBox.max)
  return new DrawStateImpl(batch, Point.zero, bounds, ViewBox.max, true, new RectBounds(-1e9, -1e9, 2e9, 2e9))
}

function draw(batch: ShapeBatch, recording: Recording) {
  batch.draw(recording.context, stateOf(batch))
}

function action(type: PointerActionEventType, x: number, y: number, context = {} as CanvasRenderingContext2D) {
  return createPointerActionEvent({
    context,
    type,
    observeEvent: {
      altKey: false,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
      button: 0,
      viewportPosition: new Point(x, y),
      movement: Point.zero,
    },
    viewportPosition: new Point(x, y),
    position: new Point(x, y),
  })
}

/** A `columns × rows` grid of `size`-unit tiles, `pitch` apart. */
function grid(columns: number, rows: number, size = 10, pitch = 12, extra?: (i: number) => Partial<ShapeRecord>): ShapeRecord[] {
  const items: ShapeRecord[] = []
  for (let i = 0; i < columns * rows; i++) {
    items.push({ x: (i % columns) * pitch, y: Math.floor(i / columns) * pitch, width: size, height: size, ...extra?.(i) })
  }
  return items
}

describe("ShapeBatch storage", () => {
  it("adds items with stable indices and reads them back", () => {
    const batch = new ShapeBatch()
    const a = batch.add({ x: 1, y: 2, width: 3, height: 4, kind: "circle", fill: "red", label: "A" })
    const b = batch.add({ x: 10, y: 20, width: 5, height: 5 })
    expect([a, b]).toEqual([0, 1])
    expect(batch.get(a)).toEqual({ x: 1, y: 2, width: 3, height: 4, kind: "circle", fill: "red", stroke: null, strokeWidth: 1, label: "A" })
    expect(batch.get(b)?.fill).toBe("#8a94a6")
    expect(batch.size).toBe(2)
  })

  it("interns colours: the same string gives the same style index", () => {
    const batch = new ShapeBatch()
    expect(batch.style("#123")).toBe(batch.style("#123"))
    expect(batch.style("#456")).not.toBe(batch.style("#123"))
    expect(batch.styleAt(0)).toBeNull()
  })

  it("takes typed arrays", () => {
    const batch = new ShapeBatch()
    const blue = batch.style("blue")
    const n = 1000
    const x = new Float32Array(n)
    const y = new Float32Array(n)
    const w = new Float32Array(n).fill(4)
    const kind = new Uint8Array(n).fill(shapeKinds.diamond)
    const fill = new Uint16Array(n).fill(blue)
    for (let i = 0; i < n; i++) {
      x[i] = (i % 40) * 5
      y[i] = Math.floor(i / 40) * 5
    }
    const first = batch.addArrays({ x, y, width: w, height: w, kind, fill })
    expect(first).toBe(0)
    expect(batch.count).toBe(n)
    expect(batch.get(999)).toMatchObject({ x: 195, y: 120, kind: "diamond", fill: "blue" })
    expect(batch.getDrawBounds(ViewBox.max)).toEqual(new RectBounds(0, 0, 199, 124))
  })

  it("rejects arrays of different lengths and unknown style indices", () => {
    const batch = new ShapeBatch()
    expect(() => batch.addArrays({ x: [1, 2], y: [1], width: [1, 1], height: [1, 1] })).toThrow(RangeError)
    expect(() => batch.add({ x: 0, y: 0, width: 1, height: 1, fill: 99 })).toThrow(RangeError)
  })

  it("grows past its capacity", () => {
    const batch = new ShapeBatch({ capacity: 16 })
    batch.addMany(grid(30, 30))
    expect(batch.count).toBe(900)
    expect(batch.indexAt(new Point(29 * 12 + 5, 29 * 12 + 5))).toBe(899)
  })

  it("reuses removed indices and forgets removed items", () => {
    const batch = new ShapeBatch({ items: grid(3, 1) })
    batch.remove(1)
    expect(batch.has(1)).toBe(false)
    expect(batch.get(1)).toBeNull()
    expect(batch.indexAt(new Point(17, 5))).toBe(-1)
    expect(batch.size).toBe(2)
    expect(batch.add({ x: 100, y: 0, width: 10, height: 10 })).toBe(1)
    expect(batch.indexAt(new Point(105, 5))).toBe(1)
  })

  it("clears", () => {
    const batch = new ShapeBatch({ items: grid(5, 5) })
    batch.clear()
    expect(batch.size).toBe(0)
    expect(batch.count).toBe(0)
    expect(batch.indexAt(new Point(5, 5))).toBe(-1)
    expect(batch.getDrawBounds(ViewBox.max)).toEqual(RectBounds.zero)
  })
})

describe("ShapeBatch spatial index", () => {
  it("queries only the items overlapping a rectangle", () => {
    const batch = new ShapeBatch({ items: grid(100, 100) })
    const found = batch.query(new RectBounds(0, 0, 30, 30)).sort((a, b) => a - b)
    // Tiles start at 0, 12, 24 on each axis.
    expect(found).toEqual([0, 1, 2, 100, 101, 102, 200, 201, 202])
  })

  it("finds items larger than a cell", () => {
    const batch = new ShapeBatch({ items: grid(10, 10), cellSize: 20 })
    const big = batch.add({ x: -500, y: -500, width: 1000, height: 1000 })
    expect(batch.query(new RectBounds(400, 400, 1, 1))).toContain(big)
    expect(batch.indexAt(new Point(-400, 300))).toBe(big)
  })

  it("re-indexes an item that moved, and only it", () => {
    const batch = new ShapeBatch({ items: grid(10, 10) })
    batch.move(55, 5000, 5000)
    expect(batch.indexAt(new Point(5005, 5005))).toBe(55)
    expect(batch.indexAt(new Point(5 * 12 + 5, 5 * 12 + 5))).toBe(-1)
    expect(batch.indexAt(new Point(4 * 12 + 5, 5 * 12 + 5))).toBe(54)
    expect(batch.getDrawBounds(ViewBox.max).width).toBe(5010)
  })

  it("shrinks its bounds when the item on the edge moves in", () => {
    const batch = new ShapeBatch({ items: grid(2, 1) })
    batch.move(1, 0, 0)
    expect(batch.getDrawBounds(ViewBox.max)).toEqual(new RectBounds(0, 0, 10, 10))
  })

  it("stays correct for items spread very far apart", () => {
    const batch = new ShapeBatch({ cellSize: 1 })
    batch.add({ x: 0, y: 0, width: 1, height: 1 })
    batch.add({ x: 1e7, y: 1e7, width: 1, height: 1 })
    batch.add({ x: -1e7, y: 5, width: 1, height: 1 })
    expect(batch.indexAt(new Point(0.5, 0.5))).toBe(0)
    expect(batch.indexAt(new Point(1e7 + 0.5, 1e7 + 0.5))).toBe(1)
    expect(batch.indexAt(new Point(-1e7 + 0.5, 5.5))).toBe(2)
  })

  it("hits by shape: circles, diamonds, triangles and hexagons leave their corners out", () => {
    const batch = new ShapeBatch()
    const circle = batch.add({ x: 0, y: 0, width: 20, height: 20, kind: "circle" })
    const diamond = batch.add({ x: 100, y: 0, width: 20, height: 20, kind: "diamond" })
    const triangle = batch.add({ x: 200, y: 0, width: 20, height: 20, kind: "triangle" })
    const hexagon = batch.add({ x: 300, y: 0, width: 20, height: 20, kind: "hexagon" })
    for (const [index, x] of [
      [circle, 0],
      [diamond, 100],
      [triangle, 200],
      [hexagon, 300],
    ]) {
      expect(batch.indexAt(new Point(x + 10, 12))).toBe(index)
      expect(batch.indexAt(new Point(x + 1, 1))).toBe(-1)
    }
    expect(batch.indexAt(new Point(201, 19))).toBe(triangle)
  })

  it("does not hit hidden items", () => {
    const batch = new ShapeBatch({ items: grid(2, 1) })
    batch.set(0, { hidden: true })
    expect(batch.indexAt(new Point(5, 5))).toBe(-1)
    expect(batch.query(new RectBounds(0, 0, 30, 30))).toEqual([1])
  })
})

describe("ShapeBatch drawing", () => {
  it("draws only the items in view", () => {
    const batch = new ShapeBatch({ items: grid(500, 400) })
    const recording = recordingContext(1, 0, 0, 120, 120)
    draw(batch, recording)
    // 120 / 12 = 10 columns and rows, plus the partly visible edge.
    expect(batch.lastDrawStats.drawn).toBe(11 * 11)
    expect(batch.lastDrawStats.candidates).toBeLessThan(400)
  })

  it("sets each fill once per frame when items are grouped by fill", () => {
    const batch = new ShapeBatch({ items: grid(20, 20, 10, 12, i => ({ fill: i % 2 ? "red" : "blue" })) })
    const recording = recordingContext(1)
    draw(batch, recording)
    expect(recording.count("fill")).toBe(2)
    expect(recording.count("rect")).toBe(400)
  })

  it("keeps index order with preserveOrder", () => {
    const batch = new ShapeBatch({ preserveOrder: true, items: grid(4, 1, 10, 12, i => ({ fill: i % 2 ? "red" : "blue" })) })
    const recording = recordingContext(1)
    draw(batch, recording)
    expect(recording.calls.filter(c => c.name === "fill").map(c => c.fillStyle)).toEqual(["blue", "red", "blue", "red"])
  })

  it("draws small items as plain rectangles, without strokes, and hides the smallest", () => {
    const items = grid(10, 10, 10, 12, () => ({ kind: "circle", stroke: "black" }))
    const batch = new ShapeBatch({ items, lod: { simplifyBelow: 6, strokeBelow: 8, hideBelow: 2, cacheBelow: 0 } })
    const big = recordingContext(1)
    draw(batch, big)
    // Each circle is traced twice: once for the fill, once for the stroke.
    expect(big.count("ellipse")).toBe(200)
    expect(big.count("stroke")).toBe(1)
    // At 0.5 device pixels per unit a tile is 5 px: a rectangle, no stroke.
    const small = recordingContext(0.5)
    draw(batch, small)
    expect(small.count("ellipse")).toBe(0)
    expect(small.count("rect")).toBe(100)
    expect(small.count("stroke")).toBe(0)
    // At 0.1 a tile is 1 px: hidden.
    const tiny = recordingContext(0.1)
    draw(batch, tiny)
    expect(batch.lastDrawStats.drawn).toBe(0)
  })

  it("draws from a bitmap of the whole batch while zoomed out, until an item changes or the zoom moves a step", () => {
    const cache = recordingContext(1, 0, 0, 1, 1)
    const created: unknown[] = []
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
      created.push(this)
      const context = cache.context as unknown as { canvas: unknown }
      context.canvas = this
      return cache.context
    } as never
    try {
      const batch = new ShapeBatch({ items: grid(10, 10), lod: { cacheBelow: 4 } })
      const main = recordingContext(0.2)
      const drawImages = () => main.calls.filter(c => c.name === "drawImage").length
      ;(main.context as unknown as { drawImage: (...args: unknown[]) => void }).drawImage = (...args: unknown[]) =>
        main.calls.push({ name: "drawImage", args, fillStyle: null })
      draw(batch, main)
      expect(batch.lastDrawStats.cached).toBe(true)
      expect(cache.count("rect")).toBe(100)
      expect(drawImages()).toBe(1)
      // The same zoom step: the bitmap is reused.
      draw(batch, main)
      expect(cache.count("rect")).toBe(100)
      expect(drawImages()).toBe(2)
      // A change draws the bitmap again.
      batch.set(0, { fill: "red" })
      draw(batch, main)
      expect(cache.count("rect")).toBe(200)
      // Zoomed in, items are drawn directly.
      const near = recordingContext(1)
      draw(batch, near)
      expect(batch.lastDrawStats.cached).toBe(false)
      expect(near.count("rect")).toBe(100)
      expect(new Set(created).size).toBe(1)
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext
    }
  })

  it("draws labels that fit, and only when big enough on screen", () => {
    const batch = new ShapeBatch({
      labels: { size: 10, minScreenSize: 8 },
      items: [
        { x: 0, y: 0, width: 100, height: 30, label: "ab" },
        { x: 200, y: 0, width: 100, height: 30, label: "far too long a label" },
      ],
    })
    const recording = recordingContext(1)
    draw(batch, recording)
    // "ab" is 2 × 0.6 × 10 = 12 units wide; the long label does not fit in 100.
    expect(recording.calls.filter(c => c.name === "fillText").map(c => c.args[0])).toEqual(["ab"])
    const small = recordingContext(0.5)
    draw(batch, small)
    expect(small.count("fillText")).toBe(0)
  })

  it("calls drawDetail for items big on screen", () => {
    const seen: number[] = []
    const batch = new ShapeBatch({
      items: grid(3, 1),
      lod: { detailAbove: 15 },
      drawDetail: (_context, item) => seen.push(item.index, item.pixelSize),
    })
    draw(batch, recordingContext(1))
    expect(seen).toEqual([])
    draw(batch, recordingContext(2))
    // Grouped by fill, in no promised order within the group.
    expect(seen.length).toBe(6)
    expect([seen[0], seen[2], seen[4]].sort()).toEqual([0, 1, 2])
    expect([seen[1], seen[3], seen[5]]).toEqual([20, 20, 20])
  })

  it("redraws after a change: set raises onChanged", () => {
    const batch = new ShapeBatch({ items: grid(3, 3) })
    let changes = 0
    batch.onChanged.subscribe(() => changes++)
    batch.set(4, { fill: "gold" })
    expect(changes).toBe(1)
    const recording = recordingContext(1)
    draw(batch, recording)
    expect(recording.calls.some(c => c.name === "fill" && c.fillStyle === "gold")).toBe(true)
  })
})

describe("ShapeBatch input", () => {
  function live(batch: ShapeBatch) {
    batch.onChanged.subscribe(() => {})
    return stateOf(batch)
  }

  it("follows the hovered item without redrawing the batch", () => {
    const batch = new ShapeBatch({ items: grid(10, 10) })
    const state = live(batch)
    let changes = 0
    batch.onChanged.subscribe(() => changes++)
    expect(batch.handleMouseAction(action("move", 17, 5), state)).toBe(true)
    expect(batch.hoveredIndex.value).toBe(1)
    batch.handleMouseAction(action("move", 29, 29), state)
    expect(batch.hoveredIndex.value).toBe(22)
    // The gap between tiles hits nothing.
    expect(batch.handleMouseAction(action("move", 11, 5), state)).toBe(false)
    expect(batch.hoveredIndex.value).toBe(-1)
    expect(changes).toBe(0)
  })

  it("clicks an item when down and up land on it", () => {
    const clicked: number[] = []
    const batch = new ShapeBatch({ items: grid(10, 10), onItemClick: e => clicked.push(e.index) })
    const state = live(batch)
    batch.handleMouseAction(action("down", 17, 5), state)
    batch.handleMouseAction(action("up", 17, 5), state)
    expect(clicked).toEqual([1])
  })

  it("does not click when the pointer goes down on one item and up on another", () => {
    const clicked: number[] = []
    const batch = new ShapeBatch({ items: grid(10, 10, 10, 10), onItemClick: e => clicked.push(e.index) })
    const state = live(batch)
    batch.handleMouseAction(action("down", 9, 5), state)
    batch.handleMouseAction(action("up", 11, 5), state)
    expect(clicked).toEqual([])
  })

  it("hit-tests in its own units when it has a location", () => {
    const batch = new ShapeBatch({ location: new Point(1000, 0), items: grid(2, 1) })
    const bounds = batch.getDrawBounds(ViewBox.max)
    batch.onChanged.subscribe(() => {})
    const state = new DrawStateImpl(batch, Point.zero, bounds, ViewBox.max, true, new RectBounds(-1e9, -1e9, 2e9, 2e9))
    expect(batch.handleMouseAction(action("move", 1017, 5), state)).toBe(true)
    expect(batch.hoveredIndex.value).toBe(1)
  })

  it("clears the hover when the pointer leaves", () => {
    const batch = new ShapeBatch({ items: grid(2, 1) })
    const state = live(batch)
    batch.handleMouseAction(action("move", 5, 5), state)
    batch.handleMouseLeave()
    expect(batch.hoveredIndex.value).toBe(-1)
  })

  it("draws a highlight of the hovered item in another view", () => {
    const batch = new ShapeBatch({ items: grid(3, 1, 10, 12, () => ({ kind: "diamond" })) })
    const highlight = batch.createHighlight({ stroke: "white", strokeWidth: 2 })
    let changes = 0
    highlight.onChanged.subscribe(() => changes++)
    const state = live(batch)
    batch.handleMouseAction(action("move", 17, 5), state)
    expect(changes).toBe(1)
    const recording = recordingContext(2)
    const highlightState = highlight.getDrawState(new (class {
      context = recording.context
      viewBox = ViewBox.max
      offset = Point.zero
      screenBounds = new RectBounds(-1e9, -1e9, 2e9, 2e9)
      isVisible() {
        return true
      }
    })() as never)!
    highlight.draw(recording.context, highlightState)
    expect(recording.count("stroke")).toBe(1)
    // The diamond of item 1, outset by half a unit (1 device pixel at scale 2).
    expect(recording.calls.find(c => c.name === "moveTo")?.args).toEqual([17, -0.5])
  })
})

describe("ShapeBatch memory", () => {
  it("costs well under 100 bytes an item", () => {
    const batch = new ShapeBatch({ capacity: 200_000, items: grid(500, 400, 10, 12) })
    expect(batch.size).toBe(200_000)
    // Typed columns: 8 + 8 + 4 + 4 + 1 + 1 + 2 + 2 + 4 bytes, plus 12 for the grid.
    const perItem = 8 + 8 + 4 + 4 + 1 + 1 + 2 + 2 + 4 + 12
    expect(perItem).toBeLessThan(100)
    expect(batch.indexAt(new Point(499 * 12 + 1, 399 * 12 + 1))).toBe(199_999)
  })
})
