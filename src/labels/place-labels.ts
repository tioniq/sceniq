/**
 * Label placement for zoomable scenes: each frame, labels go only where they have room, the most
 * important first, and never over another item's mark. Work in screen space (CSS or device pixels),
 * after the camera: a label that fits at one zoom may not fit at the next, and the answer is cheap to
 * compute again.
 *
 * ```ts
 * const placer = new LabelPlacer()
 * // every frame, for the items on screen:
 * const placed = placer.place(
 *   items.map(item => ({
 *     x: item.screenX + item.radius, y: item.screenY,           // the anchor
 *     width: textWidth(item.name), height: 14,
 *     tier: item.id === selected ? "selected" : item.id === hovered ? "hovered" : item.hub ? "important" : "normal",
 *     rank: item.degree,                                         // within a tier, higher first
 *     id: item.id,                                               // its own mark does not block it
 *   })),
 *   { obstacles: items.map(item => ({ ...circleBox(item), id: item.id })), bounds: { x0: 0, y0: 0, x1: width, y1: height } },
 * )
 * for (const label of placed) drawLabel(items[label.index], label.x, label.y)
 * ```
 *
 * It is the greedy method of most map renderers: candidates sorted by tier and rank, each tried at its
 * placements in order, kept when its box overlaps nothing kept before and no obstacle. A uniform grid of
 * screen cells keeps each test to the boxes nearby, so a few thousand candidates take well under a
 * millisecond, and the placer reuses its buffers from frame to frame.
 */

/** How much a label matters: selected before hovered before important before the rest. */
export type LabelTier = "selected" | "hovered" | "important" | "normal"

/** Where a label sits relative to its anchor point. */
export type LabelPlacement = "right" | "left" | "top" | "bottom" | "center"

/** An axis-aligned box in screen units: `x0 ≤ x1`, `y0 ≤ y1`. */
export interface LabelBox {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Something labels may not cover: a mark, an icon, a control. */
export interface LabelObstacle extends LabelBox {
  /** A label with the same `id` may cover it (an item's own mark). */
  readonly id?: unknown
}

export interface LabelCandidate {
  /** The anchor point: the label is placed relative to it. */
  readonly x: number
  readonly y: number
  /** The label's size. */
  readonly width: number
  readonly height: number
  /** Default `"normal"`. */
  readonly tier?: LabelTier
  /** Within a tier, a higher rank is placed first. Ties keep the order of the input. */
  readonly rank?: number
  /** The placements to try, in order. Default `["right"]`. */
  readonly placements?: readonly LabelPlacement[]
  /** The distance between the anchor and the label. Default: the options' `gap`. */
  readonly gap?: number
  /** Matches an obstacle's `id`: the label may cover that obstacle. */
  readonly id?: unknown
  /**
   * Placed even where it collides (at its first placement), and kept as an obstacle for the rest.
   * Default: true for the tiers in the options' `forceTiers`.
   */
  readonly force?: boolean
}

export interface PlaceLabelsOptions {
  /** Boxes no label may cover, except a label whose `id` matches. */
  readonly obstacles?: Iterable<LabelObstacle>
  /** Labels must lie inside this box (forced ones excepted). Default: anywhere. */
  readonly bounds?: LabelBox
  /** Room kept around each label, in screen units. Default 2. */
  readonly padding?: number
  /** The default distance between an anchor and its label. Default 4. */
  readonly gap?: number
  /** Tiers placed whatever they cover. Default `["selected", "hovered"]`. */
  readonly forceTiers?: readonly LabelTier[]
  /** The side of a grid cell, in screen units. Default 64. */
  readonly cellSize?: number
  /** Stop after placing this many labels. Default: no limit. */
  readonly maxLabels?: number
}

/** A label that found room. */
export interface PlacedLabel {
  /** The candidate's index in the input. */
  readonly index: number
  /** The label's top-left corner. */
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly placement: LabelPlacement
}

const tierOrder: Record<LabelTier, number> = { selected: 0, hovered: 1, important: 2, normal: 3 }
const defaultPlacements: readonly LabelPlacement[] = ["right"]
const defaultForceTiers: readonly LabelTier[] = ["selected", "hovered"]

/**
 * Places labels frame after frame, reusing its grid and buffers. See the module comment for the method;
 * {@link placeLabels} is the same for a single call.
 */
export class LabelPlacer {
  private _cellSize = 64
  private _x0 = new Float64Array(256)
  private _y0 = new Float64Array(256)
  private _x1 = new Float64Array(256)
  private _y1 = new Float64Array(256)
  private _ids: unknown[] = []
  private _count = 0
  private readonly _cells = new Map<number, number[]>()
  private readonly _usedCells: number[][] = []
  private _order: number[] = []
  private _keys = new Float64Array(256)

  /** Places `candidates` and returns those that found room, in the order they were placed. */
  place(candidates: readonly LabelCandidate[], options?: PlaceLabelsOptions): PlacedLabel[] {
    this._reset(options?.cellSize ?? 64)
    const padding = options?.padding ?? 2
    const defaultGap = options?.gap ?? 4
    const bounds = options?.bounds
    const forceTiers = options?.forceTiers ?? defaultForceTiers
    const maxLabels = options?.maxLabels ?? Infinity

    if (options?.obstacles) {
      for (const obstacle of options.obstacles) {
        this._add(obstacle.x0, obstacle.y0, obstacle.x1, obstacle.y1, obstacle.id)
      }
    }

    // Order: tier, then rank (higher first), then input order. Sorting indices by one numeric key.
    const n = candidates.length
    if (this._keys.length < n) this._keys = new Float64Array(Math.max(n, this._keys.length * 2))
    const keys = this._keys
    const order = this._order
    order.length = n
    for (let i = 0; i < n; i++) {
      order[i] = i
      const c = candidates[i]
      keys[i] = tierOrder[c.tier ?? "normal"] ?? 3
    }
    order.sort((a, b) => {
      const tier = keys[a] - keys[b]
      if (tier !== 0) return tier
      const rank = (candidates[b].rank ?? 0) - (candidates[a].rank ?? 0)
      return rank !== 0 ? rank : a - b
    })

    const placed: PlacedLabel[] = []
    for (let k = 0; k < n && placed.length < maxLabels; k++) {
      const index = order[k]
      const c = candidates[index]
      if (!(c.width > 0 && c.height > 0) || !Number.isFinite(c.x) || !Number.isFinite(c.y)) continue
      const force = c.force ?? forceTiers.includes(c.tier ?? "normal")
      const placements = c.placements ?? defaultPlacements
      const gap = c.gap ?? defaultGap
      let chosen = -1
      let bx = 0
      let by = 0
      for (let p = 0; p < placements.length; p++) {
        const [x, y] = boxAt(c, placements[p], gap)
        if (bounds && (x < bounds.x0 || y < bounds.y0 || x + c.width > bounds.x1 || y + c.height > bounds.y1)) continue
        if (this._isFree(x - padding, y - padding, x + c.width + padding, y + c.height + padding, c.id)) {
          chosen = p
          bx = x
          by = y
          break
        }
      }
      if (chosen < 0) {
        if (!force || placements.length === 0) continue
        chosen = 0
        ;[bx, by] = boxAt(c, placements[0], gap)
      }
      // A placed label is an obstacle to every later one, its own item's included.
      this._add(bx - padding, by - padding, bx + c.width + padding, by + c.height + padding, LABEL)
      placed.push({ index, x: bx, y: by, width: c.width, height: c.height, placement: placements[chosen] })
    }
    return placed
  }

  private _reset(cellSize: number): void {
    this._cellSize = cellSize > 0 ? cellSize : 64
    for (const cell of this._usedCells) cell.length = 0
    this._usedCells.length = 0
    this._count = 0
    this._ids.length = 0
  }

  private _add(x0: number, y0: number, x1: number, y1: number, id: unknown): void {
    if (!(x1 >= x0 && y1 >= y0)) return
    const i = this._count++
    if (i === this._x0.length) {
      const length = i * 2
      this._x0 = grow(this._x0, length)
      this._y0 = grow(this._y0, length)
      this._x1 = grow(this._x1, length)
      this._y1 = grow(this._y1, length)
    }
    this._x0[i] = x0
    this._y0[i] = y0
    this._x1[i] = x1
    this._y1[i] = y1
    this._ids[i] = id
    const size = this._cellSize
    const c0 = Math.floor(x0 / size)
    const c1 = Math.floor(x1 / size)
    const r0 = Math.floor(y0 / size)
    const r1 = Math.floor(y1 / size)
    // A huge box (a whole-screen obstacle) is not worth spreading over thousands of cells.
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > 4096) {
      this._cell(HUGE).push(i)
      return
    }
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        this._cell(key(c, r)).push(i)
      }
    }
  }

  private _cell(k: number): number[] {
    let cell = this._cells.get(k)
    if (!cell) {
      cell = []
      this._cells.set(k, cell)
    }
    if (cell.length === 0) this._usedCells.push(cell)
    return cell
  }

  private _isFree(x0: number, y0: number, x1: number, y1: number, id: unknown): boolean {
    const size = this._cellSize
    const c0 = Math.floor(x0 / size)
    const c1 = Math.floor(x1 / size)
    const r0 = Math.floor(y0 / size)
    const r1 = Math.floor(y1 / size)
    if (!this._isFreeIn(this._cells.get(HUGE), x0, y0, x1, y1, id)) return false
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (!this._isFreeIn(this._cells.get(key(c, r)), x0, y0, x1, y1, id)) return false
      }
    }
    return true
  }

  private _isFreeIn(cell: number[] | undefined, x0: number, y0: number, x1: number, y1: number, id: unknown): boolean {
    if (!cell) return true
    for (let k = 0; k < cell.length; k++) {
      const i = cell[k]
      if (x0 < this._x1[i] && x1 > this._x0[i] && y0 < this._y1[i] && y1 > this._y0[i]) {
        const other = this._ids[i]
        if (id !== undefined && other === id) continue
        return false
      }
    }
    return true
  }
}

/** Places labels once; see {@link LabelPlacer} to reuse buffers frame after frame. */
export function placeLabels(candidates: readonly LabelCandidate[], options?: PlaceLabelsOptions): PlacedLabel[] {
  return new LabelPlacer().place(candidates, options)
}

/** Placed labels block every later label, whatever its id. */
const LABEL = Symbol("label")
const HUGE = Number.MAX_SAFE_INTEGER

function key(column: number, row: number): number {
  // Exact for columns and rows within ±2^20 cells, which covers any screen.
  return (column + 1048576) * 2097152 + (row + 1048576)
}

function boxAt(c: LabelCandidate, placement: LabelPlacement, gap: number): [number, number] {
  switch (placement) {
    case "left":
      return [c.x - gap - c.width, c.y - c.height / 2]
    case "top":
      return [c.x - c.width / 2, c.y - gap - c.height]
    case "bottom":
      return [c.x - c.width / 2, c.y + gap]
    case "center":
      return [c.x - c.width / 2, c.y - c.height / 2]
    default:
      return [c.x + gap, c.y - c.height / 2]
  }
}

function grow(source: Float64Array, length: number): Float64Array<ArrayBuffer> {
  const result = new Float64Array(length)
  result.set(source)
  return result
}
