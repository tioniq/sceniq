import { describe, expect, it } from "vitest"
import { type LabelCandidate, LabelPlacer, placeLabels } from "../src/labels/place-labels"

const label = (x: number, y: number, extra?: Partial<LabelCandidate>): LabelCandidate => ({ x, y, width: 40, height: 10, ...extra })

describe("placeLabels", () => {
  it("places labels that do not collide, to the right of their anchors", () => {
    const placed = placeLabels([label(0, 0), label(0, 100)], { gap: 4 })
    expect(placed.map(p => [p.index, p.x, p.y])).toEqual([
      [0, 4, -5],
      [1, 4, 95],
    ])
  })

  it("drops the less important of two overlapping labels", () => {
    const placed = placeLabels([label(0, 0, { rank: 1 }), label(5, 2, { rank: 5 })])
    expect(placed.map(p => p.index)).toEqual([1])
  })

  it("orders by tier first: selected, hovered, important, normal", () => {
    const at = (tier: LabelCandidate["tier"], rank = 0) => label(0, 0, { tier, rank, force: false })
    expect(placeLabels([at("normal", 99), at("important")])[0].index).toBe(1)
    expect(placeLabels([at("important", 99), at("hovered")])[0].index).toBe(1)
    expect(placeLabels([at("hovered", 99), at("selected")])[0].index).toBe(1)
  })

  it("keeps the input order between equals", () => {
    expect(placeLabels([label(0, 0), label(1, 1)]).map(p => p.index)).toEqual([0])
  })

  it("always places selected and hovered labels, even over others", () => {
    const placed = placeLabels([label(0, 0, { tier: "important" }), label(2, 0, { tier: "hovered" }), label(4, 0, { tier: "selected" })])
    expect(placed.map(p => p.index)).toEqual([2, 1])
    // forceTiers: [] makes them compete like the rest.
    expect(placeLabels([label(0, 0, { tier: "hovered" }), label(2, 0, { tier: "selected" })], { forceTiers: [] }).map(p => p.index)).toEqual([1])
  })

  it("keeps labels off obstacles, except the item's own mark", () => {
    const mark = { x0: 0, y0: -5, x1: 100, y1: 5 }
    expect(placeLabels([label(0, 0)], { obstacles: [mark] })).toEqual([])
    expect(placeLabels([label(0, 0, { id: "a" })], { obstacles: [{ ...mark, id: "a" }] })).toHaveLength(1)
    expect(placeLabels([label(0, 0, { id: "b" })], { obstacles: [{ ...mark, id: "a" }] })).toEqual([])
  })

  it("tries the next placement when the first has no room", () => {
    const placed = placeLabels([label(0, 0, { placements: ["right", "left", "top"] })], {
      obstacles: [{ x0: 2, y0: -10, x1: 60, y1: 10 }],
      gap: 4,
    })
    expect(placed[0].placement).toBe("left")
    expect(placed[0].x).toBe(-44)
  })

  it("keeps labels inside the bounds", () => {
    const bounds = { x0: 0, y0: 0, x1: 100, y1: 100 }
    expect(placeLabels([label(70, 50)], { bounds })).toEqual([])
    expect(placeLabels([label(70, 50, { placements: ["right", "left"] })], { bounds })[0].placement).toBe("left")
  })

  it("leaves padding around each label", () => {
    // Two labels 11 apart vertically, 10 high: they touch with padding 2, not with padding 0.
    expect(placeLabels([label(0, 0), label(0, 11)], { padding: 2 })).toHaveLength(1)
    expect(placeLabels([label(0, 0), label(0, 11)], { padding: 0 })).toHaveLength(2)
  })

  it("stops at maxLabels and skips empty or invalid candidates", () => {
    expect(placeLabels([label(0, 0), label(0, 100), label(0, 200)], { maxLabels: 2 })).toHaveLength(2)
    expect(placeLabels([label(0, 0, { width: 0 }), label(Number.NaN, 0)])).toEqual([])
  })

  it("handles a huge obstacle without spreading it over the grid", () => {
    const placed = placeLabels([label(500, 500)], { obstacles: [{ x0: -1e6, y0: -1e6, x1: 1e6, y1: 1e6 }], cellSize: 16 })
    expect(placed).toEqual([])
  })

  it("reuses its buffers: a placer gives the same answer twice", () => {
    const placer = new LabelPlacer()
    const candidates = Array.from({ length: 300 }, (_, i) => label((i * 37) % 500, (i * 53) % 400, { rank: i % 7 }))
    const first = placer.place(candidates).map(p => p.index)
    const second = placer.place(candidates).map(p => p.index)
    expect(second).toEqual(first)
  })

  it("places 5,000 candidates among 5,000 obstacles in a few milliseconds", () => {
    const random = mulberry32(3)
    const candidates: LabelCandidate[] = []
    const obstacles = []
    for (let i = 0; i < 5000; i++) {
      const x = random() * 1920
      const y = random() * 1080
      candidates.push({ x: x + 6, y, width: 30 + random() * 60, height: 12, rank: Math.floor(random() * 10), id: i })
      obstacles.push({ x0: x - 5, y0: y - 5, x1: x + 5, y1: y + 5, id: i })
    }
    const placer = new LabelPlacer()
    placer.place(candidates, { obstacles })
    const start = performance.now()
    const placed = placer.place(candidates, { obstacles })
    const time = performance.now() - start
    expect(placed.length).toBeGreaterThan(100)
    expect(time).toBeLessThan(50)
  })
})

/**
 * A hand-written greedy placement, the kind placeLabels replaces: marks are obstacles of their own
 * label, labels sit 5 px right of the mark (7 px for a marked item), sorted by a rank (the selected
 * item, its neighbours, marked items, major items, the rest; within each, more links first), and the
 * selected and hovered items always show their label. placeLabels must keep exactly the same labels at
 * the same places.
 */
describe("a hand-written greedy placement, reproduced by placeLabels", () => {
  interface Text {
    id: string
    x: number
    y: number
    tier: number
    sources: number
    marked: boolean
    width: number
  }

  function handWrittenLabels(visible: Text[], r: number, sel: string | null, hover: string | null) {
    const items = visible
      .map(n => ({ n, x: n.x + r + (n.marked ? 7 : 5), y: n.y, w: n.width, rank: n.tier * 1e4 - n.sources }))
      .sort((a, b) => a.rank - b.rank)
    const G = 64
    const grid = new Map<string, { x0: number; y0: number; x1: number; y1: number; id: string }[]>()
    type B = { x0: number; y0: number; x1: number; y1: number; id: string }
    const cells = (b: B, f: (c: string) => void) => {
      for (let gx = Math.floor(b.x0 / G); gx <= Math.floor(b.x1 / G); gx++)
        for (let gy = Math.floor(b.y0 / G); gy <= Math.floor(b.y1 / G); gy++) f(`${gx},${gy}`)
    }
    const put = (b: B) =>
      cells(b, c => {
        let a = grid.get(c)
        if (!a) grid.set(c, (a = []))
        a.push(b)
      })
    const free = (b: B) => {
      let ok = true
      cells(b, c => {
        if (ok)
          for (const o of grid.get(c) || [])
            if (b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0 && o.id !== b.id) {
              ok = false
              break
            }
      })
      return ok
    }
    for (const v of visible) put({ x0: v.x - r - 2, y0: v.y - r - 2, x1: v.x + r + 2, y1: v.y + r + 2, id: v.id })
    const shown: { id: string; x: number; y: number }[] = []
    for (const it of items) {
      const b = { x0: it.x - 2, y0: it.y - 8, x1: it.x + it.w + 2, y1: it.y + 8, id: it.n.id }
      if (it.n.id !== sel && it.n.id !== hover && !free(b)) continue
      put({ ...b, id: `#${it.n.id}` })
      shown.push({ id: it.n.id, x: it.x, y: it.y })
    }
    return shown
  }

  function withPlaceLabels(visible: Text[], r: number, sel: string | null, hover: string | null) {
    const tiers = ["selected", "important", "important", "important", "normal"] as const
    const placed = placeLabels(
      visible.map(n => ({
        x: n.x + r + (n.marked ? 7 : 5),
        y: n.y,
        width: n.width,
        height: 12,
        gap: 0,
        tier: tiers[n.tier],
        // Neighbours before marked before major inside "important"; then more sources first.
        rank: (n.tier >= 1 && n.tier <= 3 ? (3 - n.tier) * 1e4 : 0) + n.sources,
        force: n.id === sel || n.id === hover,
        id: n.id,
      })),
      { obstacles: visible.map(n => ({ x0: n.x - r - 2, y0: n.y - r - 2, x1: n.x + r + 2, y1: n.y + r + 2, id: n.id })), padding: 2 },
    )
    return placed.map(p => ({ id: visible[p.index].id, x: p.x, y: p.y + 6 }))
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("matches the prototype on a random crowded screen (seed %i)", seed => {
    const random = mulberry32(seed)
    const visible: Text[] = []
    const count = 150 + Math.floor(random() * 250)
    for (let i = 0; i < count; i++) {
      visible.push({
        id: `t${i}`,
        x: Math.round(random() * 1200),
        y: Math.round(random() * 800),
        tier: i === 0 ? 0 : [1, 2, 3, 4, 4, 4, 4][Math.floor(random() * 7)],
        sources: Math.floor(random() * 12),
        marked: random() < 0.1,
        width: 40 + Math.round(random() * 120),
      })
    }
    const r = 3.2 + random() * 3.3
    const sel = "t0"
    const hover = `t${1 + Math.floor(random() * (count - 1))}`
    const expected = handWrittenLabels(visible, r, sel, hover)
    const actual = withPlaceLabels(visible, r, sel, hover)
    expect(actual.length).toBeGreaterThan(20)
    expect(actual).toEqual(expected)
  })
})

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
