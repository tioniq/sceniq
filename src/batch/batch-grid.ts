/**
 * A uniform grid over item boxes, for {@link ShapeBatch}: each item lives in the one cell holding its
 * centre, chained through typed arrays, so inserting, moving and removing an item is O(1) and the
 * index costs 12 bytes an item. An item no larger than a cell reaches at most half a cell beyond its
 * own, so a query widens its rectangle by half a cell; items larger than a cell go to a short list
 * that every query reads.
 *
 * The grid covers the cells items have been put in so far and grows (one rebuild) when an item lands
 * outside them. It reads the boxes from the arrays it is given and never copies them.
 *
 * @internal
 */
export class BatchGrid {
  private _cellSize: number
  private _originX = 0
  private _originY = 0
  private _columns = 0
  private _rows = 0
  private _heads: Int32Array = new Int32Array(0)
  private _next: Int32Array
  private _previous: Int32Array
  /** The cell an item is in; -1 when not indexed, -2 when it is in the list of large items. */
  private _cellOf: Int32Array
  private readonly _large = new Set<number>()

  constructor(
    cellSize: number,
    capacity: number,
    private readonly _boxes: BatchBoxes,
  ) {
    this._cellSize = cellSize > 0 && Number.isFinite(cellSize) ? cellSize : 64
    this._next = new Int32Array(capacity)
    this._previous = new Int32Array(capacity)
    this._cellOf = new Int32Array(capacity).fill(-1)
  }

  get cellSize(): number {
    return this._cellSize
  }

  /** How many cells the grid has now. */
  get cellCount(): number {
    return this._columns * this._rows
  }

  get largeCount(): number {
    return this._large.size
  }

  /** Makes room for items up to `capacity - 1`. */
  grow(capacity: number): void {
    if (capacity <= this._next.length) {
      return
    }
    this._next = copyInt32(this._next, capacity, 0)
    this._previous = copyInt32(this._previous, capacity, 0)
    this._cellOf = copyInt32(this._cellOf, capacity, -1)
  }

  /** Sizes the grid to cover `[minX, maxX] × [minY, maxY]` before many items are inserted. */
  reserve(minX: number, minY: number, maxX: number, maxY: number): void {
    if (!(Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY))) {
      return
    }
    // A rebuild with coarser cells returns false: compute the cells again in the new size.
    while (
      !this._ensureCovers(Math.floor(minX / this._cellSize), Math.floor(minY / this._cellSize)) ||
      !this._ensureCovers(Math.floor(maxX / this._cellSize), Math.floor(maxY / this._cellSize))
    ) {}
  }

  insert(id: number): void {
    const b = this._boxes
    const width = b.width[id]
    const height = b.height[id]
    const cx = b.x[id] + width / 2
    const cy = b.y[id] + height / 2
    if (!(Number.isFinite(cx) && Number.isFinite(cy))) {
      this._cellOf[id] = -1
      return
    }
    for (;;) {
      if (width > this._cellSize || height > this._cellSize) {
        this._large.add(id)
        this._cellOf[id] = -2
        return
      }
      const column = Math.floor(cx / this._cellSize)
      const row = Math.floor(cy / this._cellSize)
      if (this._ensureCovers(column, row)) {
        this._link(id, (row - this._originY) * this._columns + (column - this._originX))
        return
      }
    }
  }

  remove(id: number): void {
    const cell = this._cellOf[id]
    if (cell === -1) {
      return
    }
    if (cell === -2) {
      this._large.delete(id)
      this._cellOf[id] = -1
      return
    }
    const next = this._next[id]
    const previous = this._previous[id]
    if (previous >= 0) {
      this._next[previous] = next
    } else {
      this._heads[cell] = next
    }
    if (next >= 0) {
      this._previous[next] = previous
    }
    this._cellOf[id] = -1
  }

  /** Re-indexes an item whose box changed. */
  update(id: number): void {
    this.remove(id)
    this.insert(id)
  }

  clear(): void {
    this._heads.fill(-1)
    this._cellOf.fill(-1)
    this._large.clear()
  }

  /**
   * Writes into `out` (from 0) the items whose cell is near `[minX, maxX] × [minY, maxY]`: every item
   * overlapping it, and some that do not, which the caller filters. Returns how many it wrote; `out`
   * is grown when too short and returned in `result.buffer`.
   */
  query(minX: number, minY: number, maxX: number, maxY: number, result: { buffer: Int32Array }): number {
    let out = result.buffer
    let count = 0
    const push = (id: number) => {
      if (count === out.length) {
        out = copyInt32(out, Math.max(64, out.length * 2), 0)
        result.buffer = out
      }
      out[count++] = id
    }
    if (this._columns > 0) {
      const half = this._cellSize / 2
      const c0 = Math.max(this._originX, Math.floor((minX - half) / this._cellSize))
      const c1 = Math.min(this._originX + this._columns - 1, Math.floor((maxX + half) / this._cellSize))
      const r0 = Math.max(this._originY, Math.floor((minY - half) / this._cellSize))
      const r1 = Math.min(this._originY + this._rows - 1, Math.floor((maxY + half) / this._cellSize))
      const heads = this._heads
      const next = this._next
      for (let row = r0; row <= r1; row++) {
        const base = (row - this._originY) * this._columns - this._originX
        for (let column = c0; column <= c1; column++) {
          for (let id = heads[base + column]; id >= 0; id = next[id]) {
            if (count === out.length) {
              out = copyInt32(out, Math.max(64, out.length * 2), 0)
              result.buffer = out
            }
            out[count++] = id
          }
        }
      }
    }
    for (const id of this._large) {
      push(id)
    }
    return count
  }

  private _link(id: number, cell: number): void {
    const head = this._heads[cell]
    this._next[id] = head
    this._previous[id] = -1
    if (head >= 0) {
      this._previous[head] = id
    }
    this._heads[cell] = id
    this._cellOf[id] = cell
  }

  /**
   * Grows the grid, keeping every indexed item, so that it covers cell `(column, row)`. False when it
   * switched to coarser cells instead, so the caller's cell coordinates are stale.
   */
  private _ensureCovers(column: number, row: number): boolean {
    if (
      this._columns > 0 &&
      column >= this._originX &&
      column < this._originX + this._columns &&
      row >= this._originY &&
      row < this._originY + this._rows
    ) {
      return true
    }
    let minColumn = column
    let maxColumn = column
    let minRow = row
    let maxRow = row
    if (this._columns > 0) {
      minColumn = Math.min(minColumn, this._originX)
      maxColumn = Math.max(maxColumn, this._originX + this._columns - 1)
      minRow = Math.min(minRow, this._originY)
      maxRow = Math.max(maxRow, this._originY + this._rows - 1)
      // Grow with slack, so items arriving one by one along an edge do not rebuild every time.
      const slackColumns = Math.ceil((maxColumn - minColumn + 1) / 4)
      const slackRows = Math.ceil((maxRow - minRow + 1) / 4)
      if (column < this._originX) minColumn -= slackColumns
      if (column >= this._originX + this._columns) maxColumn += slackColumns
      if (row < this._originY) minRow -= slackRows
      if (row >= this._originY + this._rows) maxRow += slackRows
    }
    const columns = maxColumn - minColumn + 1
    const rows = maxRow - minRow + 1
    if (columns * rows > MAX_CELLS) {
      // Items far apart would make a huge, mostly empty grid: use coarser cells instead.
      this._rebuild(this._cellSize * Math.ceil(Math.sqrt((columns * rows) / MAX_CELLS) + 1))
      return false
    }
    const oldHeads = this._heads
    const oldColumns = this._columns
    const oldRows = this._rows
    const oldOriginX = this._originX
    const oldOriginY = this._originY
    this._heads = new Int32Array(columns * rows).fill(-1)
    this._originX = minColumn
    this._originY = minRow
    this._columns = columns
    this._rows = rows
    // Move each old cell's chain over whole: its items keep their order and links.
    for (let r = 0; r < oldRows; r++) {
      for (let c = 0; c < oldColumns; c++) {
        const head = oldHeads[r * oldColumns + c]
        if (head < 0) continue
        const cell = (r + oldOriginY - minRow) * columns + (c + oldOriginX - minColumn)
        this._heads[cell] = head
        for (let id = head; id >= 0; id = this._next[id]) {
          this._cellOf[id] = cell
        }
      }
    }
    return true
  }

  /** Re-indexes every item with a new cell size. */
  private _rebuild(cellSize: number): void {
    const ids: number[] = []
    for (let id = 0; id < this._cellOf.length; id++) {
      if (this._cellOf[id] !== -1) ids.push(id)
    }
    this._cellSize = cellSize
    this._heads = new Int32Array(0)
    this._columns = 0
    this._rows = 0
    this._cellOf.fill(-1)
    this._large.clear()
    for (const id of ids) {
      this.insert(id)
    }
  }
}

/** The boxes a {@link BatchGrid} indexes, read in place. @internal */
export interface BatchBoxes {
  readonly x: ArrayLike<number>
  readonly y: ArrayLike<number>
  readonly width: ArrayLike<number>
  readonly height: ArrayLike<number>
}

/** The most cells a grid may have before it switches to coarser cells: 16 MB of heads. */
const MAX_CELLS = 4_000_000

function copyInt32(source: Int32Array, length: number, fill: number): Int32Array {
  const result = new Int32Array(length)
  result.set(source.subarray(0, Math.min(source.length, length)))
  if (fill !== 0 && length > source.length) {
    result.fill(fill, source.length)
  }
  return result
}
