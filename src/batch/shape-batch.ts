import { createVar, EventDispatcher, type EventObserver, type Var, type Vary } from "@tioniq/eventiq"
import type { Point } from "../geo/point"
import { RectBounds } from "../graphics/rect-bounds"
import type { PointerActionEvent } from "../input/pointer-action-event"
import type { PointerKind } from "../input/pointer-observer"
import { layoutEpoch } from "../layout-epoch"
import type { ViewBox } from "../layouts/view-box"
import { type DrawState, View, type ViewOptions } from "../view"
import { createCanvasElement } from "../utils/dom"
import { BatchGrid } from "./batch-grid"

/** The shapes a {@link ShapeBatch} draws. Each fills its item's box. */
export type ShapeKind = "rect" | "roundRect" | "circle" | "diamond" | "triangle" | "hexagon"

/** The numeric codes of {@link ShapeKind}, for the `kind` array of {@link ShapeArrays}. */
export const shapeKinds: Readonly<Record<ShapeKind, number>> = {
  rect: 0,
  roundRect: 1,
  circle: 2,
  diamond: 3,
  triangle: 4,
  hexagon: 5,
}
const kindNames: readonly ShapeKind[] = ["rect", "roundRect", "circle", "diamond", "triangle", "hexagon"]

/** A colour, gradient or pattern; or a style index from {@link ShapeBatch.style}; null for none. */
export type ShapeStyle = string | CanvasGradient | CanvasPattern | number | null

/** One item of a {@link ShapeBatch}, as plain data. Coordinates are in the batch's own units. */
export interface ShapeRecord {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** Default `"rect"`. */
  readonly kind?: ShapeKind
  /** Default: the batch's `fill`. Null draws no fill. */
  readonly fill?: ShapeStyle
  /** Default: the batch's `stroke` (none unless given). */
  readonly stroke?: ShapeStyle
  /** In the batch's units. Default: the batch's `strokeWidth`. */
  readonly strokeWidth?: number
  /** Text drawn centred in the item when it is big enough on screen. */
  readonly label?: string | null
  /** A hidden item is neither drawn nor hit. */
  readonly hidden?: boolean
}

/**
 * Items as parallel arrays (typed arrays or plain), item `i` being element `i` of each. `kind` holds
 * {@link shapeKinds} codes; `fill` and `stroke` hold style indices from {@link ShapeBatch.style}
 * (0 for none). Missing arrays take the batch's defaults.
 */
export interface ShapeArrays {
  readonly x: ArrayLike<number>
  readonly y: ArrayLike<number>
  readonly width: ArrayLike<number>
  readonly height: ArrayLike<number>
  readonly kind?: ArrayLike<number>
  readonly fill?: ArrayLike<number>
  readonly stroke?: ArrayLike<number>
  readonly strokeWidth?: ArrayLike<number>
  readonly labels?: ArrayLike<string | null | undefined>
}

/**
 * When items get cheaper to draw, by their size on screen in device pixels (the larger side).
 */
export interface ShapeBatchLevelOfDetail {
  /** Items smaller than this are not drawn. Default 0: every item is drawn. */
  readonly hideBelow?: number
  /** Items smaller than this are drawn as plain filled rectangles, whatever their kind. Default 4. */
  readonly simplifyBelow?: number
  /** Items smaller than this are not stroked. Default 4. */
  readonly strokeBelow?: number
  /** `drawDetail` is called for items at least this big. Default 16. */
  readonly detailAbove?: number
  /**
   * While the average item is smaller than this on screen, the batch is drawn once into a bitmap (at
   * the zoom rounded to a step of √2) and the bitmap is reused until an item changes or the zoom moves
   * a step: zoomed out, panning costs one image. 0 turns it off. Default 4.
   */
  readonly cacheBelow?: number
}

export interface ShapeBatchLabelOptions {
  /** Default `"system-ui, sans-serif"`. */
  readonly family?: string
  /** Default 500. */
  readonly weight?: number | string
  /** The font size in the batch's units; default 0.3 of the item's height. */
  readonly size?: number
  /** Default `"#111"`. */
  readonly color?: string
  /** Labels whose text would be smaller than this many device pixels are not drawn. Default 8. */
  readonly minScreenSize?: number
}

/** What `drawDetail` gets: one item, valid only during the call (the object is reused). */
export interface ShapeBatchItem {
  index: number
  x: number
  y: number
  width: number
  height: number
  kind: ShapeKind
  /** The item's size on screen in device pixels (the larger side). */
  pixelSize: number
}

/** A pointer event on one item of a batch. */
export interface ShapeBatchItemEvent {
  readonly batch: ShapeBatch
  readonly index: number
  /** Where the pointer is, in the batch's units. */
  readonly localPosition: Point
  /** Where the pointer is on the surface, in device pixels. */
  readonly viewportPosition: Point
  /** What clicked: `"mouse"`, `"touch"` or `"pen"`. Set on clicks; absent on hover changes. */
  readonly pointerType?: PointerKind
}

export interface ShapeBatchOptions extends Omit<ViewOptions, "viewBox" | "size" | "onClick"> {
  /** Items to start with. */
  readonly items?: Iterable<ShapeRecord>
  /** Items to start with, as arrays. */
  readonly arrays?: ShapeArrays
  /** Room for this many items before the arrays grow. */
  readonly capacity?: number
  /**
   * The side of a cell of the spatial index, in the batch's units. Default: twice the larger side of the
   * average starting item (64 with none). Items larger than a cell still work, but every query reads them.
   */
  readonly cellSize?: number
  /** The default fill. Default `"#8a94a6"`. */
  readonly fill?: string | CanvasGradient | CanvasPattern | null
  /** The default stroke. Default none. */
  readonly stroke?: string | CanvasGradient | CanvasPattern | null
  /** The default stroke width in the batch's units. Default 1. */
  readonly strokeWidth?: number
  /** The corner radius of `"roundRect"` items, in the batch's units. Default 4. */
  readonly radius?: number
  readonly lod?: ShapeBatchLevelOfDetail
  readonly labels?: ShapeBatchLabelOptions
  /**
   * Draws in the index order of the items. By default items are grouped by fill, which is much faster
   * but puts overlapping items of different fills in the order of their styles.
   */
  readonly preserveOrder?: boolean
  /** Draws extra detail over items that are big on screen (see `lod.detailAbove`). */
  readonly drawDetail?: (context: CanvasRenderingContext2D, item: ShapeBatchItem) => void
  readonly onItemClick?: (event: ShapeBatchItemEvent) => void
}

const SQRT2 = Math.SQRT2
/** The largest bitmap the zoomed-out cache may take: 4096 on a side, 16 megapixels (64 MB). */
const MAX_CACHE_SIDE = 4096
const MAX_CACHE_PIXELS = 16_000_000
const FLAG_LIVE = 1
const FLAG_HIDDEN = 2

/**
 * Tens or hundreds of thousands of simple shapes in one view, without a View per shape (a View costs
 * kilobytes). Items are rows of typed arrays: about 46 bytes each, plus the label text if any.
 *
 * - **Drawing** reads only the items in view, through a spatial grid, grouped by fill so a frame sets
 *   each colour once. Small items become plain rectangles, then lose their strokes, then (optionally)
 *   disappear, by their size on screen (`lod`); labels show when they fit; `drawDetail` adds detail
 *   to items that are big on screen.
 * - **Input** goes through the same grid: {@link hoveredIndex} follows the item under the pointer and
 *   {@link onItemClick} reports clicks, both by item index. Hovering does not redraw the batch; draw a
 *   highlight with {@link createHighlight} in a layer of its own.
 * - **Updates** are per item: {@link set} rewrites one item, re-indexes it if it moved, and the layer
 *   repaints on the next frame. Indices stay stable; {@link remove} frees an index for a later
 *   {@link add}.
 *
 * ```ts
 * const batch = new ShapeBatch({ fill: "#4c8bf5", lod: { simplifyBelow: 6 } })
 * for (let i = 0; i < 50_000; i++) {
 *   batch.add({ x: (i % 250) * 24, y: Math.floor(i / 250) * 24, width: 22, height: 22, kind: "roundRect" })
 * }
 * batch.onItemClick.subscribe(({ index }) => batch.set(index, { fill: "#f5a04c" }))
 * layer.add(batch)
 * overlay.add(batch.createHighlight({ stroke: "#fff", strokeWidth: 2 }))
 * ```
 *
 * The batch is one view: its location, alpha, visibility and `hittable` apply to all items. Keep it
 * unscaled and unrotated if you want hit testing to stay exact.
 */
export class ShapeBatch extends View {
  private readonly _store: Store
  private readonly _grid: BatchGrid
  private readonly _styles: (string | CanvasGradient | CanvasPattern | null)[] = [null]
  private readonly _styleIndex = new Map<string, number>()
  private readonly _freeList: number[] = []
  private _count = 0
  private _liveCount = 0
  private readonly _defaultFill: number
  private readonly _defaultStroke: number
  private readonly _defaultStrokeWidth: number
  private readonly _radius: number
  private readonly _hideBelow: number
  private readonly _simplifyBelow: number
  private readonly _strokeBelow: number
  private readonly _detailAbove: number
  private readonly _cacheBelow: number
  private _cache: { canvas: HTMLCanvasElement; step: number; version: number } | null = null
  private _version = 0
  private _sizeSum = 0
  private readonly _labelFamily: string
  private readonly _labelWeight: string
  private readonly _labelSize: number | undefined
  private readonly _labelColor: string
  private readonly _labelMinScreen: number
  private readonly _preserveOrder: boolean
  private readonly _drawDetail: ShapeBatchOptions["drawDetail"]
  private readonly _hoveredIndex: Vary<number> = createVar(-1)
  private readonly _onItemClick = new EventDispatcher<ShapeBatchItemEvent>()
  private readonly _onItemsChanged = new EventDispatcher<void>()
  private _bounds: RectBounds | null = RectBounds.zero
  private _minX = Infinity
  private _minY = Infinity
  private _maxX = -Infinity
  private _maxY = -Infinity
  private _query = { buffer: new Int32Array(1024) }
  private _visibleIds = new Int32Array(1024)
  private _sorted = new Int32Array(1024)
  private _bucketCounts = new Int32Array(16)
  private _labelWidths = new Map<string, number>()
  private _labelEpoch = -1
  private readonly _item: ShapeBatchItem = { index: 0, x: 0, y: 0, width: 0, height: 0, kind: "rect", pixelSize: 0 }
  private _downViewport: Point | null = null
  private _downIndex = -1
  private _lastStats: ShapeBatchDrawStats = { candidates: 0, drawn: 0, labels: 0, details: 0, cached: false }

  constructor(options?: ShapeBatchOptions) {
    super(options)
    const capacity = Math.max(16, options?.capacity ?? 0, arraysLength(options?.arrays))
    this._store = new Store(capacity)
    this._defaultFill = options?.fill === null ? 0 : this.style(options?.fill ?? "#8a94a6")
    this._defaultStroke = options?.stroke == null ? 0 : this.style(options.stroke)
    this._defaultStrokeWidth = options?.strokeWidth ?? 1
    this._radius = options?.radius ?? 4
    const lod = options?.lod
    this._hideBelow = lod?.hideBelow ?? 0
    this._simplifyBelow = lod?.simplifyBelow ?? 4
    this._strokeBelow = lod?.strokeBelow ?? 4
    this._detailAbove = lod?.detailAbove ?? 16
    this._cacheBelow = lod?.cacheBelow ?? 4
    const labels = options?.labels
    this._labelFamily = labels?.family ?? "system-ui, sans-serif"
    this._labelWeight = String(labels?.weight ?? 500)
    this._labelSize = labels?.size
    this._labelColor = labels?.color ?? "#111"
    this._labelMinScreen = labels?.minScreenSize ?? 8
    this._preserveOrder = options?.preserveOrder ?? false
    this._drawDetail = options?.drawDetail
    if (options?.onItemClick) {
      this._onItemClick.subscribe(options.onItemClick)
    }

    const items = options?.items ? Array.from(options.items) : []
    let cellSize = options?.cellSize
    if (cellSize === undefined) {
      let sum = 0
      let n = 0
      const arrays = options?.arrays
      if (arrays) {
        const step = Math.max(1, Math.floor(arrays.x.length / 1000))
        for (let i = 0; i < arrays.x.length; i += step, n++) sum += Math.max(arrays.width[i], arrays.height[i])
      }
      for (let i = 0; i < items.length; i += Math.max(1, Math.floor(items.length / 1000)), n++) {
        sum += Math.max(items[i].width, items[i].height)
      }
      cellSize = n > 0 && sum > 0 ? (sum / n) * 2 : 64
    }
    this._grid = new BatchGrid(cellSize, capacity, this._store)

    // The batch redraws when its items change, not when the pointer moves over it.
    this.registerEvent(this._onItemsChanged)

    if (options?.arrays) {
      this.addArrays(options.arrays)
    }
    if (items.length > 0) {
      this.addMany(items)
    }
  }

  /** How many indices are in use, removed ones included: valid indices are `0 … count - 1`. */
  get count(): number {
    return this._count
  }

  /** How many items there are (removed ones excluded). */
  get size(): number {
    return this._liveCount
  }

  /** The item under the pointer, or -1. Hovering does not redraw the batch. */
  get hoveredIndex(): Var<number> {
    return this._hoveredIndex
  }

  get onItemClick(): EventObserver<ShapeBatchItemEvent> {
    return this._onItemClick
  }

  /** Raised after items were added, changed or removed. */
  get onItemsChanged(): EventObserver<void> {
    return this._onItemsChanged
  }

  /** What the last frame drew: items read from the index, drawn, labels and details. */
  get lastDrawStats(): Readonly<ShapeBatchDrawStats> {
    return this._lastStats
  }

  /** The side of a cell of the spatial index. */
  get cellSize(): number {
    return this._grid.cellSize
  }

  /**
   * The index of a fill or stroke style, for {@link ShapeArrays} and {@link set}. The same colour
   * string always gives the same index. Index 0 is "none".
   */
  style(value: string | CanvasGradient | CanvasPattern): number {
    if (typeof value === "string") {
      const existing = this._styleIndex.get(value)
      if (existing !== undefined) {
        return existing
      }
      const index = this._pushStyle(value)
      this._styleIndex.set(value, index)
      return index
    }
    return this._pushStyle(value)
  }

  /** The style at an index from {@link style}; null for 0 or an unknown index. */
  styleAt(index: number): string | CanvasGradient | CanvasPattern | null {
    return this._styles[index] ?? null
  }

  /** Adds an item and returns its index (a freed index when there is one). */
  add(record: ShapeRecord): number {
    const index = this._freeList.pop() ?? this._allocate(1)
    this._write(index, record, true)
    this._grid.insert(index)
    this._liveCount++
    this._growBounds(index)
    this._changed()
    return index
  }

  /** Adds items at the end and returns the index of the first; they take consecutive indices. */
  addMany(records: Iterable<ShapeRecord>): number {
    const list = Array.isArray(records) ? (records as ShapeRecord[]) : Array.from(records)
    const first = this._allocate(list.length)
    this._reserveGrid(first, list.length, i => list[i])
    for (let i = 0; i < list.length; i++) {
      this._write(first + i, list[i], true)
      this._grid.insert(first + i)
      this._growBounds(first + i)
    }
    this._liveCount += list.length
    this._changed()
    return first
  }

  /** Adds items from parallel arrays at the end and returns the index of the first. */
  addArrays(arrays: ShapeArrays): number {
    const n = arraysLength(arrays)
    const first = this._allocate(n)
    const s = this._store
    for (let i = 0; i < n; i++) {
      const id = first + i
      s.x[id] = arrays.x[i]
      s.y[id] = arrays.y[i]
      s.width[id] = arrays.width[i]
      s.height[id] = arrays.height[i]
      s.kind[id] = arrays.kind ? arrays.kind[i] : 0
      s.fill[id] = arrays.fill ? arrays.fill[i] : this._defaultFill
      s.stroke[id] = arrays.stroke ? arrays.stroke[i] : this._defaultStroke
      s.strokeWidth[id] = arrays.strokeWidth ? arrays.strokeWidth[i] : this._defaultStrokeWidth
      s.flags[id] = FLAG_LIVE
      this._sizeSum += Math.max(s.width[id], s.height[id])
      const label = arrays.labels?.[i]
      if (label != null || s.labels) this._setLabel(id, label ?? null)
    }
    this._reserveGrid(first, n)
    for (let i = 0; i < n; i++) {
      this._grid.insert(first + i)
      this._growBounds(first + i)
    }
    this._liveCount += n
    this._changed()
    return first
  }

  /**
   * Changes an item: only the fields given. Moving or resizing it re-indexes that item alone, and the
   * batch redraws on the next frame.
   */
  set(index: number, patch: Partial<ShapeRecord>): void {
    if (!this.has(index)) {
      throw new RangeError(`No item ${index} in this batch`)
    }
    const s = this._store
    const moved =
      (patch.x !== undefined && patch.x !== s.x[index]) ||
      (patch.y !== undefined && patch.y !== s.y[index]) ||
      (patch.width !== undefined && patch.width !== s.width[index]) ||
      (patch.height !== undefined && patch.height !== s.height[index])
    if (moved) {
      this._touchBounds(index)
    }
    this._write(index, patch, false)
    if (moved) {
      this._grid.update(index)
      this._growBounds(index)
    }
    this._changed()
  }

  /** Moves an item; the same as `set(index, { x, y })`. */
  move(index: number, x: number, y: number): void {
    this.set(index, { x, y })
  }

  /** Whether `index` is a current item. */
  has(index: number): boolean {
    return index >= 0 && index < this._count && (this._store.flags[index] & FLAG_LIVE) !== 0
  }

  /** The item at `index` as a record, or null when there is none. */
  get(index: number): ShapeRecord | null {
    if (!this.has(index)) {
      return null
    }
    const s = this._store
    const record: {
      -readonly [K in keyof ShapeRecord]: ShapeRecord[K]
    } = {
      x: s.x[index],
      y: s.y[index],
      width: s.width[index],
      height: s.height[index],
      kind: kindNames[s.kind[index]] ?? "rect",
      fill: this._styles[s.fill[index]] ?? null,
      stroke: this._styles[s.stroke[index]] ?? null,
      strokeWidth: s.strokeWidth[index],
    }
    const label = s.labels?.[index]
    if (label != null) record.label = label
    if (s.flags[index] & FLAG_HIDDEN) record.hidden = true
    return record
  }

  /** Removes an item; its index may be given to a later {@link add}. */
  remove(index: number): void {
    if (!this.has(index)) {
      return
    }
    this._touchBounds(index)
    this._grid.remove(index)
    this._sizeSum -= Math.max(this._store.width[index], this._store.height[index])
    this._store.flags[index] = 0
    if (this._store.labels) this._store.labels[index] = null
    this._freeList.push(index)
    this._liveCount--
    if (this._hoveredIndex.value === index) this._hoveredIndex.value = -1
    this._changed()
  }

  /** Removes every item. */
  clear(): void {
    this._grid.clear()
    this._store.flags.fill(0, 0, this._count)
    this._store.labels = null
    this._freeList.length = 0
    this._count = 0
    this._liveCount = 0
    this._sizeSum = 0
    this._cache = null
    this._hoveredIndex.value = -1
    this._minX = this._minY = Infinity
    this._maxX = this._maxY = -Infinity
    this._bounds = null
    this._changed()
  }

  /**
   * The items overlapping a rectangle in the batch's units (hidden ones excluded), in no particular
   * order.
   */
  query(rect: RectBounds): number[] {
    const result: number[] = []
    const n = this._grid.query(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height, this._query)
    const ids = this._query.buffer
    const s = this._store
    const x1 = rect.x + rect.width
    const y1 = rect.y + rect.height
    for (let i = 0; i < n; i++) {
      const id = ids[i]
      if (s.flags[id] !== FLAG_LIVE) continue
      if (s.x[id] > x1 || s.y[id] > y1 || s.x[id] + s.width[id] < rect.x || s.y[id] + s.height[id] < rect.y) continue
      result.push(id)
    }
    return result
  }

  /** The topmost item whose shape contains a point in the batch's units, or -1. */
  indexAt(point: Point): number {
    const n = this._grid.query(point.x, point.y, point.x, point.y, this._query)
    const ids = this._query.buffer
    let best = -1
    for (let i = 0; i < n; i++) {
      const id = ids[i]
      if (id > best && this._store.flags[id] === FLAG_LIVE && this._contains(id, point.x, point.y)) {
        best = id
      }
    }
    return best
  }

  /** An item's box in the batch's units, or null when there is no such item. */
  itemBounds(index: number): RectBounds | null {
    if (!this.has(index)) {
      return null
    }
    const s = this._store
    return new RectBounds(s.x[index], s.y[index], s.width[index], s.height[index])
  }

  /**
   * A view that draws one item of this batch, over it: put it in a layer above the batch's, with the
   * same camera, so a hover highlight repaints that small layer and not the whole batch. It follows
   * `index` (default: {@link hoveredIndex}) and the item's changes.
   */
  createHighlight(options?: ShapeBatchHighlightOptions): View {
    return new ShapeBatchHighlight(this, options)
  }

  /** @internal Draws one item's path (for highlights). */
  tracePath(context: CanvasRenderingContext2D, index: number, inset = 0): void {
    const s = this._store
    this._trace(context, s.kind[index], s.x[index] - inset, s.y[index] - inset, s.width[index] + inset * 2, s.height[index] + inset * 2)
  }

  protected override doGetDrawBounds(_measuredBox: ViewBox): RectBounds {
    return this._bounds ?? this._recomputeBounds()
  }

  /**
   * Hit-tests the items through the index: sets {@link hoveredIndex}, raises {@link onItemClick} when
   * the pointer goes down and up on the same item without moving more than the scene's `clickSlop`, and takes the
   * event only over an item. The view's own `hovered`, `pressed` and `onClick` stay unused, so moving
   * over the batch does not redraw it.
   */
  override handleMouseAction(action: PointerActionEvent, state: DrawState): boolean {
    if (action.type === "leave" || !this.visible.value || !this.enabled.value || !this.hittable.value || !state.visibleInScreen) {
      this._release()
      return false
    }
    const localAction = this.toLocalAction(action, state)
    const location = this.location.value
    const local = localAction.position.subtract(state.globalOffset).subtract(location)
    const index = this.indexAt(local)
    if (this._hoveredIndex.value !== index) {
      this._hoveredIndex.value = index
    }
    if (this._downViewport !== null && this._downViewport.distance(action.viewportPosition) > action.clickSlop) {
      this._downIndex = -1
      this._downViewport = null
    }
    if (index < 0) {
      if (action.type === "up") {
        this._downIndex = -1
        this._downViewport = null
      }
      return false
    }
    action.target = this
    if (action.type === "down") {
      if (action.button === 0) {
        this._downIndex = index
        this._downViewport = action.viewportPosition
      }
    } else if (action.type === "up") {
      const clicked = this._downIndex === index && action.button === 0
      this._downIndex = -1
      this._downViewport = null
      if (clicked) {
        const event: ShapeBatchItemEvent = {
          batch: this,
          index,
          localPosition: local,
          viewportPosition: action.viewportPosition,
          pointerType: action.pointerType,
        }
        action.deliverClick(() => this._onItemClick.dispatch(event))
      }
    }
    const cursor = this.hoverCursor.value
    if (cursor != null) {
      action.cursor = cursor
    }
    return true
  }

  override handleMouseLeave(): void {
    super.handleMouseLeave()
    this._release()
  }

  private _release(): void {
    this._downIndex = -1
    this._downViewport = null
    if (this._hoveredIndex.value !== -1) {
      this._hoveredIndex.value = -1
    }
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    if (this._liveCount === 0) {
      this._lastStats = { candidates: 0, drawn: 0, labels: 0, details: 0, cached: false }
      return
    }
    const t = context.getTransform()
    const scale = Math.hypot(t.a, t.b)
    if (!(scale > 0)) {
      return
    }
    if (this._cacheBelow > 0 && (this._sizeSum / this._liveCount) * scale < this._cacheBelow && this._drawCached(context, scale)) {
      return
    }
    this._cache = null
    this._render(context, t, scale)
  }

  /** Draws the batch from a bitmap of all its items, made again when stale. False when it cannot. */
  private _drawCached(context: CanvasRenderingContext2D, scale: number): boolean {
    const bounds = this.doGetDrawBounds(null as never)
    const step = SQRT2 ** Math.ceil(Math.log(scale) / Math.log(SQRT2) - 1e-9)
    const width = Math.ceil(bounds.width * step) + 2
    const height = Math.ceil(bounds.height * step) + 2
    if (width > MAX_CACHE_SIDE || height > MAX_CACHE_SIDE || width * height > MAX_CACHE_PIXELS) {
      return false
    }
    let cache = this._cache
    if (!cache || cache.version !== this._version || cache.step !== step) {
      const canvas = cache?.canvas ?? (globalThis.document ? createCanvasElement() : null)
      const cacheContext = canvas?.getContext("2d")
      if (!canvas || !cacheContext) {
        return false
      }
      canvas.width = width
      canvas.height = height
      cacheContext.setTransform(step, 0, 0, step, 1 - bounds.x * step, 1 - bounds.y * step)
      this._render(cacheContext, cacheContext.getTransform(), step)
      cache = { canvas, step, version: this._version }
      this._cache = cache
    }
    this._lastStats.cached = true
    context.drawImage(cache.canvas, bounds.x - 1 / step, bounds.y - 1 / step, width / step, height / step)
    return true
  }

  /** Draws the items in the part of the batch `context` shows. */
  private _render(context: CanvasRenderingContext2D, t: DOMMatrix, scale: number): void {
    const stats = { candidates: 0, drawn: 0, labels: 0, details: 0, cached: false }
    this._lastStats = stats
    const inverse = t.inverse()
    const w = context.canvas.width
    const h = context.canvas.height
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let i = 0; i < 4; i++) {
      const px = i & 1 ? w : 0
      const py = i & 2 ? h : 0
      const x = inverse.a * px + inverse.c * py + inverse.e
      const y = inverse.b * px + inverse.d * py + inverse.f
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }

    // The items in view, big enough to draw.
    const n = this._grid.query(minX, minY, maxX, maxY, this._query)
    stats.candidates = n
    const ids = this._query.buffer
    const s = this._store
    const { x: xs, y: ys, width: ws, height: hs, flags } = s
    if (this._visibleIds.length < n) this._visibleIds = new Int32Array(Math.max(n, this._visibleIds.length * 2))
    const visible = this._visibleIds
    const hideBelow = this._hideBelow / scale
    let count = 0
    for (let i = 0; i < n; i++) {
      const id = ids[i]
      if (flags[id] !== FLAG_LIVE) continue
      const x = xs[id]
      const y = ys[id]
      const iw = ws[id]
      const ih = hs[id]
      if (x > maxX || y > maxY || x + iw < minX || y + ih < minY) continue
      if (hideBelow > 0 && Math.max(iw, ih) < hideBelow) continue
      visible[count++] = id
    }
    stats.drawn = count
    if (count === 0) {
      return
    }

    const order = this._order(visible, count)
    this._drawShapes(context, order, count, scale)
    const drawDetail = this._drawDetail
    if (drawDetail) {
      stats.details = this._drawDetails(context, drawDetail, order, count, scale)
    }
    const labels = s.labels
    if (labels) {
      stats.labels = this._drawLabels(context, labels, order, count, scale)
    }
  }

  /** The visible items in drawing order: index order, or grouped by fill (stable within a group). */
  private _order(visible: Int32Array, count: number): Int32Array {
    if (this._preserveOrder) {
      const slice = visible.subarray(0, count)
      slice.sort()
      return slice
    }
    const fills = this._store.fill
    const styles = this._styles.length
    if (this._bucketCounts.length < styles + 1) this._bucketCounts = new Int32Array(styles * 2 + 1)
    const counts = this._bucketCounts
    counts.fill(0, 0, styles + 1)
    for (let i = 0; i < count; i++) counts[fills[visible[i]] + 1]++
    for (let i = 1; i <= styles; i++) counts[i] += counts[i - 1]
    if (this._sorted.length < count) this._sorted = new Int32Array(Math.max(count, this._sorted.length * 2))
    const sorted = this._sorted
    for (let i = 0; i < count; i++) {
      const id = visible[i]
      sorted[counts[fills[id]]++] = id
    }
    return sorted
  }

  private _drawShapes(context: CanvasRenderingContext2D, order: Int32Array, count: number, scale: number): void {
    const s = this._store
    const { x: xs, y: ys, width: ws, height: hs, kind: kinds, fill: fills, stroke: strokes, strokeWidth: widths } = s
    const simplify = this._simplifyBelow / scale
    const strokeMin = this._strokeBelow / scale
    // Simplified rectangles grow by half a device pixel so neighbours leave no hairline gaps.
    const grow = 0.5 / scale
    let start = 0
    while (start < count) {
      // A run: consecutive items with the same fill.
      const fill = fills[order[start]]
      let end = start + 1
      while (end < count && fills[order[end]] === fill) end++
      let anyStroke = false
      if (fill !== 0) {
        context.fillStyle = this._styles[fill] as string
        let pathOpen = false
        for (let i = start; i < end; i++) {
          const id = order[i]
          const iw = ws[id]
          const ih = hs[id]
          const size = Math.max(iw, ih)
          if (strokes[id] !== 0 && size >= strokeMin) anyStroke = true
          if (!pathOpen) {
            context.beginPath()
            pathOpen = true
          }
          if (size < simplify) {
            context.rect(xs[id], ys[id], iw + grow, ih + grow)
            continue
          }
          this._trace(context, kinds[id], xs[id], ys[id], iw, ih)
        }
        if (pathOpen) context.fill()
      } else {
        for (let i = start; i < end && !anyStroke; i++) {
          const id = order[i]
          if (strokes[id] !== 0 && Math.max(ws[id], hs[id]) >= strokeMin) anyStroke = true
        }
      }
      if (anyStroke) {
        // Strokes of the run, one path per stroke style and width in a row.
        let currentStroke = -1
        let currentWidth = -1
        let pathOpen = false
        for (let i = start; i < end; i++) {
          const id = order[i]
          const stroke = strokes[id]
          if (stroke === 0 || Math.max(ws[id], hs[id]) < strokeMin) continue
          const width = widths[id]
          if (stroke !== currentStroke || width !== currentWidth) {
            if (pathOpen) context.stroke()
            context.strokeStyle = this._styles[stroke] as string
            context.lineWidth = width
            currentStroke = stroke
            currentWidth = width
            context.beginPath()
            pathOpen = true
          }
          this._trace(context, kinds[id], xs[id], ys[id], ws[id], hs[id])
        }
        if (pathOpen) context.stroke()
      }
      start = end
    }
  }

  private _drawDetails(
    context: CanvasRenderingContext2D,
    draw: NonNullable<ShapeBatchOptions["drawDetail"]>,
    order: Int32Array,
    count: number,
    scale: number,
  ): number {
    const s = this._store
    const min = this._detailAbove / scale
    const item = this._item
    let drawn = 0
    for (let i = 0; i < count; i++) {
      const id = order[i]
      const size = Math.max(s.width[id], s.height[id])
      if (size < min) continue
      item.index = id
      item.x = s.x[id]
      item.y = s.y[id]
      item.width = s.width[id]
      item.height = s.height[id]
      item.kind = kindNames[s.kind[id]] ?? "rect"
      item.pixelSize = size * scale
      draw(context, item)
      drawn++
    }
    return drawn
  }

  private _drawLabels(
    context: CanvasRenderingContext2D,
    labels: ReadonlyArray<string | null>,
    order: Int32Array,
    count: number,
    scale: number,
  ): number {
    const s = this._store
    if (this._labelEpoch !== layoutEpoch()) {
      this._labelWidths.clear()
      this._labelEpoch = layoutEpoch()
    }
    const minFont = this._labelMinScreen / scale
    const reference = 100
    context.textAlign = "center"
    context.textBaseline = "middle"
    context.fillStyle = this._labelColor
    let currentFont = -1
    let drawn = 0
    for (let i = 0; i < count; i++) {
      const id = order[i]
      const label = labels[id]
      if (!label) continue
      const fontSize = this._labelSize ?? s.height[id] * 0.3
      if (fontSize < minFont) continue
      let width = this._labelWidths.get(label)
      if (width === undefined) {
        context.font = `${this._labelWeight} ${reference}px ${this._labelFamily}`
        currentFont = -1
        width = context.measureText(label).width / reference
        this._labelWidths.set(label, width)
      }
      if (width * fontSize > s.width[id] * 0.92) continue
      if (fontSize !== currentFont) {
        context.font = `${this._labelWeight} ${fontSize}px ${this._labelFamily}`
        currentFont = fontSize
      }
      context.fillText(label, s.x[id] + s.width[id] / 2, s.y[id] + s.height[id] / 2)
      drawn++
    }
    return drawn
  }

  private _trace(context: CanvasRenderingContext2D, kind: number, x: number, y: number, w: number, h: number): void {
    switch (kind) {
      case 1: {
        const r = Math.min(this._radius, w / 2, h / 2)
        if (r > 0 && typeof context.roundRect === "function") {
          context.roundRect(x, y, w, h, r)
        } else {
          context.rect(x, y, w, h)
        }
        return
      }
      case 2: {
        const rx = w / 2
        const ry = h / 2
        context.moveTo(x + w, y + ry)
        context.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2)
        return
      }
      case 3:
        context.moveTo(x + w / 2, y)
        context.lineTo(x + w, y + h / 2)
        context.lineTo(x + w / 2, y + h)
        context.lineTo(x, y + h / 2)
        context.closePath()
        return
      case 4:
        context.moveTo(x + w / 2, y)
        context.lineTo(x + w, y + h)
        context.lineTo(x, y + h)
        context.closePath()
        return
      case 5:
        context.moveTo(x + w / 2, y)
        context.lineTo(x + w, y + h / 4)
        context.lineTo(x + w, y + (h * 3) / 4)
        context.lineTo(x + w / 2, y + h)
        context.lineTo(x, y + (h * 3) / 4)
        context.lineTo(x, y + h / 4)
        context.closePath()
        return
      default:
        context.rect(x, y, w, h)
    }
  }

  /** Whether a point lies inside an item's shape. */
  private _contains(id: number, px: number, py: number): boolean {
    const s = this._store
    const x = s.x[id]
    const y = s.y[id]
    const w = s.width[id]
    const h = s.height[id]
    if (px < x || py < y || px > x + w || py > y + h) {
      return false
    }
    const hw = w / 2
    const hh = h / 2
    if (hw === 0 || hh === 0) {
      return true
    }
    // Normalised: the centre at (0, 0), the box from -1 to 1.
    const u = Math.abs(px - x - hw) / hw
    const v = (py - y - hh) / hh
    switch (s.kind[id]) {
      case 2:
        return u * u + v * v <= 1
      case 3:
        return u + Math.abs(v) <= 1
      case 4:
        return u <= (v + 1) / 2
      case 5:
        return Math.abs(v) <= 1 - u / 2
      default:
        return true
    }
  }

  private _write(index: number, record: Partial<ShapeRecord>, full: boolean): void {
    const s = this._store
    if (!full) this._sizeSum -= Math.max(s.width[index], s.height[index])
    if (record.x !== undefined) s.x[index] = record.x
    if (record.y !== undefined) s.y[index] = record.y
    if (record.width !== undefined) s.width[index] = record.width
    if (record.height !== undefined) s.height[index] = record.height
    if (record.kind !== undefined || full) s.kind[index] = shapeKinds[record.kind ?? "rect"] ?? 0
    if (record.fill !== undefined || full) s.fill[index] = this._styleOf(record.fill, this._defaultFill)
    if (record.stroke !== undefined || full) s.stroke[index] = this._styleOf(record.stroke, this._defaultStroke)
    if (record.strokeWidth !== undefined || full) s.strokeWidth[index] = record.strokeWidth ?? this._defaultStrokeWidth
    if (record.label !== undefined || (full && s.labels)) this._setLabel(index, record.label ?? null)
    if (record.hidden !== undefined || full) {
      s.flags[index] = FLAG_LIVE | (record.hidden ? FLAG_HIDDEN : 0)
    }
    this._sizeSum += Math.max(s.width[index], s.height[index])
  }

  private _styleOf(value: ShapeStyle | undefined, fallback: number): number {
    if (value === undefined) return fallback
    if (value === null) return 0
    if (typeof value === "number") {
      if (!(value >= 0 && value < this._styles.length)) {
        throw new RangeError(`Unknown style index ${value}: get indices from batch.style()`)
      }
      return value
    }
    return this.style(value)
  }

  private _setLabel(index: number, label: string | null): void {
    const s = this._store
    if (!s.labels) {
      if (label == null) return
      s.labels = new Array(s.capacity).fill(null)
    }
    s.labels[index] = label
  }

  private _pushStyle(value: string | CanvasGradient | CanvasPattern): number {
    if (this._styles.length >= 65535) {
      throw new RangeError("A ShapeBatch holds at most 65,535 styles")
    }
    this._styles.push(value)
    return this._styles.length - 1
  }

  /** Takes `n` new indices at the end, growing the arrays as needed; returns the first. */
  private _allocate(n: number): number {
    const first = this._count
    const needed = first + n
    if (needed > this._store.capacity) {
      const capacity = Math.max(needed, this._store.capacity * 2)
      this._store.grow(capacity)
      this._grid.grow(capacity)
    }
    this._count = needed
    return first
  }

  /** Sizes the grid for a block of new items before they are inserted one by one. */
  private _reserveGrid(first: number, n: number, record?: (i: number) => ShapeRecord): void {
    if (n < 64) return
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (let i = 0; i < n; i++) {
      const r = record?.(i)
      const x = r ? r.x : this._store.x[first + i]
      const y = r ? r.y : this._store.y[first + i]
      if (x < minX) minX = x
      if (y < minY) minY = y
      if (x > maxX) maxX = x
      if (y > maxY) maxY = y
    }
    this._grid.reserve(minX, minY, maxX, maxY)
  }

  private _growBounds(id: number): void {
    const s = this._store
    if (this._bounds === null) return
    const x = s.x[id]
    const y = s.y[id]
    const x1 = x + s.width[id]
    const y1 = y + s.height[id]
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(x1) && Number.isFinite(y1))) return
    if (x < this._minX || y < this._minY || x1 > this._maxX || y1 > this._maxY) {
      this._minX = Math.min(this._minX, x)
      this._minY = Math.min(this._minY, y)
      this._maxX = Math.max(this._maxX, x1)
      this._maxY = Math.max(this._maxY, y1)
      this._bounds = new RectBounds(this._minX, this._minY, this._maxX - this._minX, this._maxY - this._minY)
    }
  }

  /** Called before an item moves or goes: when it touched the edge, the bounds must be recomputed. */
  private _touchBounds(id: number): void {
    const s = this._store
    if (
      s.x[id] <= this._minX ||
      s.y[id] <= this._minY ||
      s.x[id] + s.width[id] >= this._maxX ||
      s.y[id] + s.height[id] >= this._maxY
    ) {
      this._bounds = null
    }
  }

  private _recomputeBounds(): RectBounds {
    const s = this._store
    this._minX = this._minY = Infinity
    this._maxX = this._maxY = -Infinity
    this._bounds = RectBounds.zero
    for (let id = 0; id < this._count; id++) {
      if (s.flags[id] & FLAG_LIVE) this._growBounds(id)
    }
    // _growBounds only ever replaces a non-null bounds with another, so this is never null here.
    return this._bounds ?? RectBounds.zero
  }

  private _changed(): void {
    this._version++
    this._onItemsChanged.dispatch()
  }
}

export interface ShapeBatchDrawStats {
  /** Items the spatial index offered for the visible area. */
  candidates: number
  /** Items drawn. */
  drawn: number
  labels: number
  details: number
  /** Drawn from the bitmap of the whole batch (`lod.cacheBelow`). */
  cached: boolean
}

export interface ShapeBatchHighlightOptions {
  /** The item to draw; default the batch's {@link ShapeBatch.hoveredIndex}. -1 draws nothing. */
  readonly index?: Var<number>
  readonly fill?: string | CanvasGradient | CanvasPattern | null
  /** Default `"#ffffff"`. */
  readonly stroke?: string | CanvasGradient | CanvasPattern | null
  /** In device pixels, whatever the zoom. Default 2. */
  readonly strokeWidth?: number
  /** How far outside the item the outline lies, in device pixels. Default 1. */
  readonly inset?: number
}

/** Draws one item of a batch, following an index variable. */
class ShapeBatchHighlight extends View {
  private readonly _index: Var<number>
  private readonly _fill: string | CanvasGradient | CanvasPattern | null
  private readonly _stroke: string | CanvasGradient | CanvasPattern | null
  private readonly _strokeWidth: number
  private readonly _inset: number

  constructor(
    private readonly _batch: ShapeBatch,
    options?: ShapeBatchHighlightOptions,
  ) {
    super({ location: _batch.location, hittable: false })
    this._index = this.registerVar(options?.index ?? _batch.hoveredIndex)
    this.registerEvent(_batch.onItemsChanged)
    this._fill = options?.fill ?? null
    this._stroke = options?.stroke === undefined ? "#ffffff" : options.stroke
    this._strokeWidth = options?.strokeWidth ?? 2
    this._inset = options?.inset ?? 1
  }

  protected override doGetDrawBounds(_measuredBox: ViewBox): RectBounds {
    // Generous, so a thick outline at any zoom stays inside the bounds the layer culls by.
    const bounds = this._batch.itemBounds(this._index.value)
    return bounds ? bounds.withPadding(Math.max(bounds.width, bounds.height)) : RectBounds.zero
  }

  protected override doDraw(context: CanvasRenderingContext2D): void {
    const index = this._index.value
    if (!this._batch.has(index)) {
      return
    }
    const t = context.getTransform()
    const scale = Math.hypot(t.a, t.b) || 1
    context.beginPath()
    this._batch.tracePath(context, index, this._inset / scale)
    if (this._fill) {
      context.fillStyle = this._fill
      context.fill()
    }
    if (this._stroke) {
      context.strokeStyle = this._stroke
      context.lineWidth = this._strokeWidth / scale
      context.stroke()
    }
  }
}

/** The items' columns. Fields are replaced when the arrays grow; the grid reads them through this object. */
class Store {
  x: Float64Array
  y: Float64Array
  width: Float32Array
  height: Float32Array
  kind: Uint8Array
  flags: Uint8Array
  fill: Uint16Array
  stroke: Uint16Array
  strokeWidth: Float32Array
  labels: (string | null)[] | null = null

  constructor(public capacity: number) {
    this.x = new Float64Array(capacity)
    this.y = new Float64Array(capacity)
    this.width = new Float32Array(capacity)
    this.height = new Float32Array(capacity)
    this.kind = new Uint8Array(capacity)
    this.flags = new Uint8Array(capacity)
    this.fill = new Uint16Array(capacity)
    this.stroke = new Uint16Array(capacity)
    this.strokeWidth = new Float32Array(capacity)
  }

  grow(capacity: number): void {
    this.x = grown(this.x, new Float64Array(capacity))
    this.y = grown(this.y, new Float64Array(capacity))
    this.width = grown(this.width, new Float32Array(capacity))
    this.height = grown(this.height, new Float32Array(capacity))
    this.kind = grown(this.kind, new Uint8Array(capacity))
    this.flags = grown(this.flags, new Uint8Array(capacity))
    this.fill = grown(this.fill, new Uint16Array(capacity))
    this.stroke = grown(this.stroke, new Uint16Array(capacity))
    this.strokeWidth = grown(this.strokeWidth, new Float32Array(capacity))
    if (this.labels) {
      const previous = this.labels.length
      this.labels.length = capacity
      this.labels.fill(null, previous)
    }
    this.capacity = capacity
  }
}

function grown<T extends Float64Array | Float32Array | Uint8Array | Uint16Array>(source: T, target: T): T {
  target.set(source as never)
  return target
}

function arraysLength(arrays: ShapeArrays | undefined): number {
  if (!arrays) return 0
  const n = arrays.x.length
  if (arrays.y.length !== n || arrays.width.length !== n || arrays.height.length !== n) {
    throw new RangeError("ShapeArrays: x, y, width and height must have the same length")
  }
  return n
}
