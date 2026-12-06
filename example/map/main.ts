import {
  attachZoomPan,
  LevelOfDetailRegistry,
  LevelOfDetailView,
  PathView,
  Point,
  polylinePath,
  RectBounds,
  Scene,
  ShapeBatch,
  Size,
  shapeKinds,
  View,
  ViewBox,
} from "@tioniq/sceniq"
import { createVar, type Var } from "@tioniq/eventiq"
import { createDemoPage } from "../shared/page"
import source from "./main.ts?raw"

const page = createDemoPage({
  id: "map",
  title: "50k-shape map",
  description:
    "A procedural island of 250 × 200 = 50,000 tiles, all items of one ShapeBatch (about 50 bytes a tile, not a view each). " +
    "It draws only the tiles on screen through a spatial grid: plain squares when small, rounded tiles with glyphs when large, one bitmap of the island when far out. " +
    "Hover and clicks are hit-tested through the same grid; a click recolours one tile. " +
    "Landmarks are LevelOfDetailViews whose illustrations are built only when they are big enough on screen, at most 24 at a time. " +
    "The minimap is a second surface with its own camera.",
  source,
  hint: "Wheel, pinch or double-click to zoom · drag (and fling) to pan · click a tile to mark it · click or drag the minimap to jump",
})

// ---------------------------------------------------------------------------------------------
// Terrain: fractal value noise shaped into an island. 50,000 tiles, deterministic.
// ---------------------------------------------------------------------------------------------

const COLUMNS = 250
const ROWS = 200
const TILE = 24
const WORLD = new Size(COLUMNS * TILE, ROWS * TILE)

type Terrain = "deep" | "water" | "shallow" | "sand" | "grass" | "meadow" | "forest" | "hills" | "rock" | "snow"
const palette: Record<Terrain, string> = {
  deep: "#173452",
  water: "#1f4a73",
  shallow: "#2f6f99",
  sand: "#d9c48c",
  grass: "#6fae5a",
  meadow: "#8cc46b",
  forest: "#3e7a45",
  hills: "#8d936b",
  rock: "#9a958e",
  snow: "#eef2f5",
}

const terrain: Terrain[] = new Array(COLUMNS * ROWS)
const noise = valueNoise(11)
for (let row = 0; row < ROWS; row++) {
  for (let column = 0; column < COLUMNS; column++) {
    const nx = column / COLUMNS - 0.5
    const ny = row / ROWS - 0.5
    const falloff = 1 - Math.min(1, Math.hypot(nx * 1.15, ny * 1.3) * 1.75)
    const height = fbm(noise, column / 38, row / 38) * 0.75 + falloff * 0.5 - 0.6
    const moisture = fbm(noise, column / 22 + 100, row / 22 + 100)
    terrain[row * COLUMNS + column] =
      height < -0.18
        ? "deep"
        : height < -0.06
          ? "water"
          : height < 0
            ? "shallow"
            : height < 0.04
              ? "sand"
              : height < 0.22
                ? moisture > 0.56
                  ? "forest"
                  : moisture > 0.45
                    ? "grass"
                    : "meadow"
                : height < 0.32
                  ? "hills"
                  : height < 0.4
                    ? "rock"
                    : "snow"
  }
}

// ---------------------------------------------------------------------------------------------
// Tiles: fifty thousand items of one ShapeBatch, not fifty thousand views. The batch draws only the
// tiles on screen (a spatial grid), as plain squares when they are small and as a bitmap of the
// whole island when zoomed far out; glyphs are drawn over tiles that are big enough to show them.
// ---------------------------------------------------------------------------------------------

const MARKED = "#ff5d73"
const marked = new Set<number>()
const tiles = new ShapeBatch({
  capacity: COLUMNS * ROWS,
  radius: 4,
  hoverCursor: "pointer",
  lod: { simplifyBelow: 8, detailAbove: 14, cacheBelow: 6 },
  drawDetail: (context, item) => drawGlyph(context, terrain[item.index], item.x - 1, item.y - 1, item.index * 7919),
  // Clicking a tile marks it: one item changes, the rest stay as they are.
  onItemClick: ({ index }) => {
    if (marked.delete(index)) {
      tiles.set(index, { fill: palette[terrain[index]] })
    } else {
      marked.add(index)
      tiles.set(index, { fill: MARKED })
    }
    showStatus()
  },
})
{
  const n = COLUMNS * ROWS
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  const side = new Float32Array(n).fill(TILE - 2)
  const kind = new Uint8Array(n).fill(shapeKinds.roundRect)
  const fill = new Uint16Array(n)
  const styles = Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, tiles.style(color)]))
  for (let i = 0; i < n; i++) {
    x[i] = (i % COLUMNS) * TILE + 1
    y[i] = Math.floor(i / COLUMNS) * TILE + 1
    fill[i] = styles[terrain[i]]
  }
  tiles.addArrays({ x, y, width: side, height: side, kind, fill })
}

function drawGlyph(context: CanvasRenderingContext2D, kind: Terrain, x: number, y: number, seed: number): void {
  const cx = x + TILE / 2
  const cy = y + TILE / 2
  context.lineWidth = 1.4
  context.lineCap = "round"
  switch (kind) {
    case "forest":
      context.fillStyle = "#24572c"
      triangle(context, cx - 4, cy + 5, cx, cy - 6, cx + 4, cy + 5)
      if (seed % 3 === 0) triangle(context, cx + 2, cy + 6, cx + 6, cy - 2, cx + 10, cy + 6)
      break
    case "water":
    case "shallow":
      if (seed % 4 !== 0) break
      context.strokeStyle = "rgba(255, 255, 255, 0.28)"
      context.beginPath()
      context.moveTo(cx - 6, cy)
      context.quadraticCurveTo(cx - 3, cy - 3, cx, cy)
      context.quadraticCurveTo(cx + 3, cy + 3, cx + 6, cy)
      context.stroke()
      break
    case "hills":
      context.strokeStyle = "#6c7150"
      context.beginPath()
      context.arc(cx, cy + 6, 7, Math.PI * 1.15, Math.PI * 1.85)
      context.stroke()
      break
    case "rock":
    case "snow":
      context.fillStyle = kind === "rock" ? "#77736d" : "#c9d3dc"
      triangle(context, cx - 7, cy + 6, cx, cy - 7, cx + 7, cy + 6)
      break
    case "meadow":
      if (seed % 5 !== 0) break
      context.fillStyle = "#f4d35e"
      context.beginPath()
      context.arc(cx, cy, 1.8, 0, Math.PI * 2)
      context.fill()
      break
    case "sand":
      context.fillStyle = "rgba(120, 95, 50, 0.35)"
      context.fillRect(cx - 4, cy + 2, 1.5, 1.5)
      context.fillRect(cx + 3, cy - 3, 1.5, 1.5)
      break
  }
}

function triangle(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
  c.beginPath()
  c.moveTo(x1, y1)
  c.lineTo(x2, y2)
  c.lineTo(x3, y3)
  c.closePath()
  c.fill()
}

const scene = new Scene(page.canvas.getContext("2d")!)
page.watch(scene)
const surface = scene.createSurface()
const camera = surface.camera
surface.createLayer(0, { name: "tiles" }).add(tiles)
// The hover outline has a layer of its own: moving over the tiles repaints this small layer only.
surface.createLayer(1, { name: "highlight" }).add(tiles.createHighlight({ stroke: "#ffffff", strokeWidth: 2 }))
const landmarks = surface.createLayer(2, { skipOffscreenLayout: true, name: "landmarks" })

const status = document.createElement("span")
page.controls.append(status)
function showStatus() {
  const index = tiles.hoveredIndex.value
  const tile = index >= 0 ? `${terrain[index]} at (${index % COLUMNS}, ${Math.floor(index / COLUMNS)})` : "none"
  status.textContent = `Tile under the pointer: ${tile} · marked: ${marked.size}`
}
tiles.hoveredIndex.subscribe(showStatus)

// ---------------------------------------------------------------------------------------------
// Landmarks: a pin when small, an illustration built on demand when large.
// ---------------------------------------------------------------------------------------------

const LANDMARK = TILE * 2

/** The cheap view: a coloured pin. */
class PinView extends View {
  constructor(
    location: Point,
    private readonly hue: number,
  ) {
    super({ location, viewBox: ViewBox.strictSize(new Size(LANDMARK, LANDMARK)) })
  }

  protected override doDraw(context: CanvasRenderingContext2D): void {
    const c = LANDMARK / 2
    context.fillStyle = "rgba(0, 0, 0, 0.25)"
    context.beginPath()
    context.ellipse(c, LANDMARK - 6, 9, 4, 0, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = `hsl(${this.hue} 70% 55%)`
    context.strokeStyle = "#fff"
    context.lineWidth = 3
    context.beginPath()
    context.arc(c, c - 4, 11, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }
}

const random = mulberry32(5)
const registry = new LevelOfDetailRegistry(24)
const landmarkPoints: Point[] = []
const syllables = ["bri", "mo", "ka", "lun", "dor", "vel", "ash", "tor", "wyn", "fen", "sel", "rha", "gil", "orn"]
const endings = ["moor", "haven", "fell", "ford", "watch", "crest", "holm", "stead"]
for (let attempt = 0; landmarkPoints.length < 140 && attempt < 20000; attempt++) {
  const column = Math.floor(random() * (COLUMNS - 2))
  const row = Math.floor(random() * (ROWS - 2))
  const kind = terrain[row * COLUMNS + column]
  if (kind === "deep" || kind === "water" || kind === "shallow" || kind === "snow") continue
  const point = new Point(column * TILE, row * TILE)
  if (landmarkPoints.some(p => p.distance(point) < TILE * 9)) continue
  landmarkPoints.push(point)
  const name = cap(pick(syllables) + pick(syllables)) + pick(endings)
  const hue = Math.floor(random() * 360)
  landmarks.add(
    new LevelOfDetailView({
      low: new PinView(point, hue),
      createHigh: () => createIllustration(point, hue, name),
      lowResolutionWidth: 70,
      registry,
    }),
  )
}

/**
 * The detailed view: a little castle painted into an offscreen bitmap. Building it takes a moment
 * (a timeout stands in for a download or a decode), and the pin is drawn until it is ready.
 */
function createIllustration(location: Point, hue: number, name: string) {
  const ready = createVar(false)
  let bitmap: HTMLCanvasElement | null = null
  setTimeout(() => {
    bitmap = paintCastle(hue, name)
    ready.value = true
  }, 120)
  return { view: new IllustrationView(location, ready, () => bitmap), isReady: () => ready.value }
}

class IllustrationView extends View {
  constructor(
    location: Point,
    ready: Var<boolean>,
    private readonly bitmap: () => HTMLCanvasElement | null,
  ) {
    super({ location, viewBox: ViewBox.strictSize(new Size(LANDMARK, LANDMARK)) })
    // The view changes, and its layer redraws, when the picture is ready.
    this.registerVar(ready)
  }

  protected override doDraw(context: CanvasRenderingContext2D): void {
    const bitmap = this.bitmap()
    if (bitmap) context.drawImage(bitmap, 0, 0, LANDMARK, LANDMARK)
  }
}

function paintCastle(hue: number, name: string): HTMLCanvasElement {
  const size = 256
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const c = canvas.getContext("2d")!
  const sky = c.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2)
  sky.addColorStop(0, `hsl(${hue} 60% 92%)`)
  sky.addColorStop(1, `hsl(${hue} 45% 70%)`)
  c.fillStyle = sky
  c.beginPath()
  c.roundRect(4, 4, size - 8, size - 8, 36)
  c.fill()
  c.strokeStyle = "#fff"
  c.lineWidth = 8
  c.stroke()
  const wall = `hsl(${hue} 18% 52%)`
  const dark = `hsl(${hue} 22% 36%)`
  c.fillStyle = wall
  c.fillRect(54, 120, 148, 78)
  for (const x of [44, 172]) {
    c.fillRect(x, 82, 40, 116)
    c.fillStyle = dark
    for (let i = 0; i < 3; i++) c.fillRect(x + i * 15, 70, 10, 14)
    c.fillStyle = wall
  }
  c.fillStyle = dark
  for (let i = 0; i < 6; i++) c.fillRect(64 + i * 24, 108, 12, 14)
  c.beginPath()
  c.arc(128, 198, 22, Math.PI, 0)
  c.fill()
  c.fillStyle = "#ffe08a"
  for (const [x, y] of [
    [58, 110],
    [186, 110],
    [92, 146],
    [156, 146],
  ]) {
    c.fillRect(x, y, 10, 16)
  }
  c.strokeStyle = dark
  c.lineWidth = 3
  c.beginPath()
  c.moveTo(192, 70)
  c.lineTo(192, 36)
  c.stroke()
  c.fillStyle = `hsl(${(hue + 180) % 360} 75% 55%)`
  c.beginPath()
  c.moveTo(192, 36)
  c.lineTo(222, 45)
  c.lineTo(192, 54)
  c.fill()
  c.fillStyle = "rgba(20, 24, 32, 0.85)"
  c.beginPath()
  c.roundRect(28, 210, 200, 30, 15)
  c.fill()
  c.fillStyle = "#fff"
  c.font = "600 18px system-ui, sans-serif"
  c.textAlign = "center"
  c.fillText(name, 128, 231)
  return canvas
}

// ---------------------------------------------------------------------------------------------
// Camera, controls and the minimap: a second surface in the corner with its own camera.
// ---------------------------------------------------------------------------------------------

const MINIMAP = new Size(250, 200)
const MARGIN = 16
const minimapRect = scene.size.with(scene.dpr).map(([size, dpr]) => {
  const width = MINIMAP.width * dpr
  const height = MINIMAP.height * dpr
  return new RectBounds(size.width - width - MARGIN * dpr, size.height - height - MARGIN * dpr, width, height)
})
const minimap = scene.createSurface({ order: 1, rect: minimapRect, name: "minimap" })
const minimapLayer = minimap.createLayer(0)
minimap.camera.zoomTo(MINIMAP.width / WORLD.width)

const overview = document.createElement("canvas")
overview.width = COLUMNS
overview.height = ROWS
{
  const c = overview.getContext("2d")!
  for (let i = 0; i < terrain.length; i++) {
    c.fillStyle = palette[terrain[i]]
    c.fillRect(i % COLUMNS, Math.floor(i / COLUMNS), 1, 1)
  }
}
minimapLayer.add(
  new (class extends View {
    protected override doDraw(context: CanvasRenderingContext2D): void {
      context.fillStyle = palette.deep
      context.fillRect(0, 0, WORLD.width, WORLD.height)
      context.imageSmoothingEnabled = false
      context.drawImage(overview, 0, 0, WORLD.width, WORLD.height)
      context.imageSmoothingEnabled = true
      context.strokeStyle = "rgba(255, 255, 255, 0.6)"
      context.lineWidth = 2 / (MINIMAP.width / WORLD.width)
      context.strokeRect(0, 0, WORLD.width, WORLD.height)
    }
  })({ viewBox: ViewBox.strictSize(WORLD) }),
)

// The main camera's visible area, as a variable the minimap's frame is bound to.
const visibleArea = createVar(RectBounds.zero)
const updateVisibleArea = () => {
  const topLeft = camera.deviceToWorld(new Point(0, 0))
  visibleArea.value = RectBounds.fromTwoPoints(topLeft, camera.getCurrentEnd())
}
camera.onMatrixChanged.subscribe(updateVisibleArea)
surface.size.subscribe(updateVisibleArea)
minimapLayer.add(
  new PathView({
    path: visibleArea.map(r =>
      polylinePath([r.topLeft, r.topRight, r.bottomRight, r.bottomLeft], true),
    ),
    strokeColor: "#ffd166",
    fillColor: "rgba(255, 209, 102, 0.12)",
    lineWidth: 2,
    constantScreenWidth: true,
    hittable: false,
  }),
)

const inMinimap = (cssPoint: Point) => minimapRect.value.contains(cssPoint.multiply(scene.dpr.value))
attachZoomPan(scene, surface, {
  wheel: "zoom",
  minZoom: 0.12,
  maxZoom: 8,
  shouldPanStart: event => !inMinimap(event.viewportPosition),
  shouldHandleWheel: event => !inMinimap(event.viewportPosition),
  // A drag released while moving glides on; a double-click zooms in (with Shift, out).
  inertia: true,
  doubleClickZoom: true,
})

let draggingMinimap = false
const jumpTo = (cssPoint: Point) => {
  const rect = minimapRect.value
  const device = cssPoint.multiply(scene.dpr.value)
  camera.panCenterTo(minimap.camera.deviceToWorld(new Point(device.x - rect.x, device.y - rect.y)))
}
scene.pointerObserver.onPointerDown.subscribe(event => {
  if (inMinimap(event.viewportPosition)) {
    draggingMinimap = true
    jumpTo(event.viewportPosition)
  }
})
scene.pointerObserver.onPointerMove.subscribe(event => {
  if (draggingMinimap) jumpTo(event.viewportPosition)
})
scene.pointerObserver.onPointerUp.subscribe(() => {
  draggingMinimap = false
})

// Start with the whole island in view; the button flies back to it.
const island = new RectBounds(0, 0, WORLD.width, WORLD.height)
camera.fitBounds(island, { padding: 16 })
const fit = document.createElement("button")
fit.textContent = "Whole island"
fit.addEventListener("click", () => camera.fitBounds(island, { padding: 16, animate: { duration: 700 } }))
page.controls.prepend(fit)
// Export: the scene drawn again at twice its pixels, as a PNG.
const save = document.createElement("button")
save.textContent = "Save PNG (2×)"
save.addEventListener("click", async () => {
  const blob = await scene.toBlob({ scale: 2, background: palette.deep })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = "island.png"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
})
fit.after(save)

// For the screenshot script: where to zoom in, on the page.
Object.assign(window, {
  __demo: {
    /** The size of a PNG export at `scale`, for checking export in a real browser. */
    async exportSize(scale: number) {
      const blob = await scene.toBlob({ scale })
      const bitmap = await createImageBitmap(blob)
      return { width: bitmap.width, height: bitmap.height, bytes: blob.size, canvas: [page.canvas.width, page.canvas.height] }
    },
    zoomPoint() {
      // The landmark with the most kinds of terrain around it, so the shot shows a coast.
      const variety = (p: Point) => {
        const kinds = new Set<Terrain>()
        const column = Math.round(p.x / TILE)
        const row = Math.round(p.y / TILE)
        for (let r = Math.max(0, row - 8); r < Math.min(ROWS, row + 8); r++) {
          for (let c = Math.max(0, column - 15); c < Math.min(COLUMNS, column + 15); c++) kinds.add(terrain[r * COLUMNS + c])
        }
        return kinds.size
      }
      const target = landmarkPoints.reduce((a, b) => (variety(b) > variety(a) ? b : a))
      const screen = camera.worldToDevice(new Point(target.x + LANDMARK / 2, target.y + LANDMARK / 2)).divide(scene.dpr.value)
      const rect = page.canvas.getBoundingClientRect()
      return { x: rect.left + screen.x, y: rect.top + screen.y }
    },
  },
})

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

function valueNoise(seed: number) {
  const rand = mulberry32(seed)
  const size = 256
  const values = Array.from({ length: size * size }, () => rand())
  const at = (x: number, y: number) => values[((y & (size - 1)) * size + (x & (size - 1))) | 0]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const tx = smooth(x - x0)
    const ty = smooth(y - y0)
    const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx
    const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx
    return top * (1 - ty) + bottom * ty
  }
}

function fbm(n: (x: number, y: number) => number, x: number, y: number): number {
  let sum = 0
  let amplitude = 0.5
  let frequency = 1
  for (let i = 0; i < 5; i++) {
    sum += n(x * frequency, y * frequency) * amplitude
    amplitude *= 0.5
    frequency *= 2
  }
  return sum
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]
}

function cap(text: string): string {
  return text[0].toUpperCase() + text.slice(1)
}

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
