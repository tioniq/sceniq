// The benchmark behind the numbers in the README (`npm run bench`): builds n tiles as one ShapeBatch
// or as n views, then times frames with everything on screen and zoomed in. Driven by
// example/bench.mjs through window.__bench; open it by hand at /bench/?n=50000 to look.
import { FrameScheduler, Point, RoundedRectangleView, Scene, ShapeBatch, Size, type View } from "@tioniq/sceniq"

const TILE = 24
const palette = ["#173452", "#1f4a73", "#2f6f99", "#d9c48c", "#6fae5a", "#8cc46b", "#3e7a45", "#8d936b", "#9a958e", "#eef2f5"]

let pending: (() => void) | null = null
const scheduler = new FrameScheduler({ requestFrame: callback => (pending = callback) })
const canvas = document.getElementById("canvas") as HTMLCanvasElement
const scene = new Scene(canvas.getContext("2d")!, { scheduler })
const surface = scene.createSurface()
const layer = surface.createLayer(0)
const camera = surface.camera
let columns = 0
let rows = 0
let keep: unknown = null

function flush(): number {
  const start = performance.now()
  while (pending) {
    const run = pending
    pending = null
    run()
  }
  return performance.now() - start
}

function kindAt(i: number): number {
  // A cheap deterministic pattern of terrain-like patches.
  const c = i % columns
  const r = Math.floor(i / columns)
  const v = Math.sin(c / 9) + Math.cos(r / 7) + Math.sin((c + r) / 23)
  return Math.max(0, Math.min(palette.length - 1, Math.floor((v + 3) * 1.6)))
}

const bench = {
  /** Builds n tiles; returns the milliseconds it took. */
  build(n: number, mode: "batch" | "views", cacheBelow?: number): number {
    columns = Math.round(Math.sqrt(n * 1.25))
    rows = Math.ceil(n / columns)
    const start = performance.now()
    if (mode === "batch") {
      const x = new Float64Array(n)
      const y = new Float64Array(n)
      const size = new Float32Array(n).fill(TILE - 2)
      const kind = new Uint8Array(n).fill(1)
      const fill = new Uint16Array(n)
      const batch = new ShapeBatch({ capacity: n, hoverCursor: "pointer", lod: { cacheBelow } })
      const styles = palette.map(color => batch.style(color))
      for (let i = 0; i < n; i++) {
        x[i] = (i % columns) * TILE + 1
        y[i] = Math.floor(i / columns) * TILE + 1
        fill[i] = styles[kindAt(i)]
      }
      batch.addArrays({ x, y, width: size, height: size, kind, fill })
      layer.add(batch)
      keep = batch
    } else {
      const views: View[] = []
      for (let i = 0; i < n; i++) {
        const view = new RoundedRectangleView({
          location: new Point((i % columns) * TILE + 1, Math.floor(i / columns) * TILE + 1),
          size: new Size(TILE - 2, TILE - 2),
          radius: 4,
          fillColor: palette[kindAt(i)],
        })
        views.push(view)
      }
      layer.addComponents(views)
      keep = views
    }
    const time = performance.now() - start
    flush()
    return time
  },

  /** Times `frames` frames, each after a small pan; `zoom` "all" fits everything, "in" shows ~1,500 tiles. */
  frames(zoom: "all" | "in", frames = 60): { first: number; median: number; p95: number; visible: number } {
    const width = columns * TILE
    const height = rows * TILE
    const fit = Math.min(1280 / width, 800 / height)
    camera.zoomTo(zoom === "all" ? fit : 1.5)
    camera.panCenterTo(new Point(width / 2, height / 2))
    const first = flush()
    const times: number[] = []
    for (let i = 0; i < frames; i++) {
      camera.pan(new Point(i % 2 ? 3 : -3, 0))
      times.push(flush())
    }
    times.sort((a, b) => a - b)
    const batch = keep instanceof ShapeBatch ? keep : null
    return {
      first,
      median: times[Math.floor(times.length / 2)],
      p95: times[Math.floor(times.length * 0.95)],
      visible: batch ? batch.lastDrawStats.drawn : -1,
    }
  },

  /** Times hit tests at random points (pointer moves over the batch). */
  hits(count = 10000): number {
    const batch = keep instanceof ShapeBatch ? keep : null
    if (!batch) return -1
    let found = 0
    const start = performance.now()
    for (let i = 0; i < count; i++) {
      const p = new Point(Math.random() * columns * TILE, Math.random() * rows * TILE)
      if (batch.indexAt(p) >= 0) found++
    }
    return ((performance.now() - start) / count) * 1000
  },

  /** Times per-item updates: `count` colour changes and moves, then the frame that shows them. */
  updates(count = 1000): { perUpdateMicros: number; frame: number } {
    const batch = keep instanceof ShapeBatch ? keep : null
    if (!batch) return { perUpdateMicros: -1, frame: -1 }
    const start = performance.now()
    for (let i = 0; i < count; i++) {
      const index = Math.floor(Math.random() * batch.count)
      const item = batch.get(index)!
      batch.set(index, { fill: palette[i % palette.length], x: item.x + 1 })
    }
    const time = performance.now() - start
    return { perUpdateMicros: (time / count) * 1000, frame: flush() }
  },
}

Object.assign(window, { __bench: bench })

const params = new URLSearchParams(location.search)
if (params.has("n")) {
  bench.build(Number(params.get("n")), (params.get("mode") as "batch" | "views") ?? "batch")
  bench.frames("all", 1)
}
