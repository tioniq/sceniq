import {
  animationInterpolators,
  attachZoomPan,
  Color,
  Container,
  type LabelCandidate,
  type LabelObstacle,
  LabelPlacer,
  LinearLayout,
  PathView,
  Point,
  quadraticPath,
  RectBounds,
  RoundedRectangleView,
  Scene,
  Size,
  TextView,
  View,
  ViewBox,
} from "@tioniq/sceniq"
import { createVar, type Vary } from "@tioniq/eventiq"
import { createDemoPage } from "../shared/page"
import source from "./main.ts?raw"

const page = createDemoPage({
  id: "graph",
  title: "Node graph",
  description:
    "500 nodes and about 700 curved edges laid out by a live force simulation. Every node position is an eventiq variable; " +
    "edges and labels are derived from them, so moving a node redraws only what depends on it. Hover a node to light up its " +
    "neighbours, click to select and centre it, drag to move it. Labels are placed every frame by a LabelPlacer: only where they have room " +
    "and cover no node, the selected and hovered first, then hubs and the focused neighbourhood; zooming in makes room for more.",
  source,
  hint: "Wheel or pinch to zoom · drag the background to pan · drag a node to move it · Esc clears the selection",
})

// ---------------------------------------------------------------------------------------------
// A random clustered graph, the same on every load.
// ---------------------------------------------------------------------------------------------

const random = mulberry32(7)
const clusterNames = ["Vega", "Lyra", "Orion", "Draco", "Hydra", "Cygnus", "Aquila", "Pavo"]
const clusterColors = ["#6aa8ff", "#ff7aa8", "#7ee0a1", "#ffb86b", "#b49bff", "#5fd4e6", "#f2e46b", "#ff8a65"]
const NODE_COUNT = 500

interface GraphNode {
  readonly id: number
  readonly cluster: number
  readonly label: string
  readonly position: Vary<Point>
  readonly neighbours: Set<number>
  vx: number
  vy: number
  radius: number
  pinned: boolean
}

const nodes: GraphNode[] = []
const edges: [number, number][] = []
for (let i = 0; i < NODE_COUNT; i++) {
  const cluster = Math.floor(random() * clusterNames.length)
  const angle = (cluster / clusterNames.length) * Math.PI * 2
  const center = new Point(Math.cos(angle) * 600, Math.sin(angle) * 420)
  const position = center.add(new Point((random() - 0.5) * 300, (random() - 0.5) * 300))
  nodes.push({
    id: i,
    cluster,
    label: `${clusterNames[cluster]}-${String(i).padStart(3, "0")}`,
    position: createVar(position),
    neighbours: new Set(),
    vx: 0,
    vy: 0,
    radius: 4,
    pinned: false,
  })
}
const link = (a: number, b: number) => {
  if (a === b || nodes[a].neighbours.has(b)) return
  nodes[a].neighbours.add(b)
  nodes[b].neighbours.add(a)
  edges.push([a, b])
}
for (let i = 1; i < NODE_COUNT; i++) {
  // Preferential attachment inside the cluster makes hubs; a few links cross clusters.
  const sameCluster = nodes.filter(n => n.id < i && n.cluster === nodes[i].cluster)
  const pool = sameCluster.length > 0 && random() > 0.08 ? sameCluster : nodes.slice(0, i)
  const weights = pool.map(n => n.neighbours.size + 1)
  link(i, pool[pickWeighted(weights)].id)
  if (random() < 0.42) link(i, pool[pickWeighted(weights)].id)
}
for (const node of nodes) {
  node.radius = 4 + Math.sqrt(node.neighbours.size) * 2.6
}

// ---------------------------------------------------------------------------------------------
// The scene: one surface with a camera, three layers (edges, nodes, labels) and an info card.
// ---------------------------------------------------------------------------------------------

const scene = new Scene(page.canvas.getContext("2d")!)
page.watch(scene)
const surface = scene.createSurface()
const edgeLayer = surface.createLayer(0, { name: "edges" })
const nodeLayer = surface.createLayer(1, { name: "nodes" })
const labelLayer = surface.createLayer(2, { name: "labels", attachCamera: false })
const overlay = surface.createLayer(3, { name: "card", attachCamera: false })
const camera = surface.camera

const hovered = createVar<number | null>(null)
const selected = createVar<number | null>(null)
/** The node whose neighbourhood is lit: the hovered one, else the selected one. */
const focus = hovered.with(selected).map(([h, s]) => h ?? s)
const isNear = (focused: number | null, id: number) =>
  focused === null || focused === id || nodes[focused].neighbours.has(id)

for (const [a, b] of edges) {
  const from = nodes[a]
  const to = nodes[b]
  const color = Color.parse(clusterColors[from.cluster])
  edgeLayer.add(
    new PathView({
      path: from.position.with(to.position).map(([p, q]) => {
        // Bend each edge a little to the side, so parallel edges do not overlap.
        const mid = p.add(q).divide(2)
        const normal = new Point(q.y - p.y, p.x - q.x).multiply(0.12)
        return quadraticPath(p, mid.add(normal), q)
      }),
      strokeColor: focus.map(f =>
        f === null
          ? "rgba(150, 165, 190, 0.22)"
          : f === a || f === b
            ? color.withOpacity(0.9).toString()
            : "rgba(150, 165, 190, 0.05)",
      ),
      lineWidth: focus.map(f => (f !== null && (f === a || f === b) ? 2 : 1)),
      constantScreenWidth: true,
      hittable: false,
    }),
  )
}

for (const node of nodes) {
  const r = node.radius
  const color = clusterColors[node.cluster]
  const view = new RoundedRectangleView({
    location: node.position.map(p => p.shift(-r, -r)),
    size: new Size(r * 2, r * 2),
    radius: r,
    fillColor: color,
    strokeColor: selected.map(s => (s === node.id ? "#ffffff" : "rgba(10, 12, 18, 0.9)")),
    lineWidth: 1.5,
    strokeAlignment: "inner",
    alpha: focus.map(f => (isNear(f, node.id) ? 1 : 0.16)),
    hoverScale: 1.35,
    hoverCursor: "pointer",
    onClick: () => {
      selected.value = selected.value === node.id ? null : node.id
      if (selected.value !== null) {
        camera.panCenterToAnimated(node.position.value, {
          duration: 600,
          interpolator: animationInterpolators.easeInOut,
        })
      }
    },
  })
  view.hovered.subscribe(isHovered => {
    if (isHovered) hovered.value = node.id
    else if (hovered.value === node.id) hovered.value = null
  })
  nodeLayer.add(view)
}

// ---------------------------------------------------------------------------------------------
// Labels: one view in a screen-fixed layer places every label each frame with a LabelPlacer. A label
// shows only where it has room and covers no other node: the selected and hovered nodes always, then
// the focused neighbourhood and the hubs, then the rest by degree. Zooming in makes room for more.
// ---------------------------------------------------------------------------------------------

const LABEL_FONT = "400 10.5px system-ui, sans-serif"
const HUB_FONT = "600 12px system-ui, sans-serif"
const isHub = (node: GraphNode) => node.neighbours.size >= 6

class GraphLabels extends View {
  private readonly placer = new LabelPlacer()
  private readonly widths = new Map<number, number>()
  placed = 0

  constructor() {
    super({ hittable: false })
    // Redraw when anything a label depends on moves: the camera, a node, the focus.
    this.registerEvent(camera.onMatrixChanged)
    this.registerVar(focus)
    this.registerVar(selected)
    this.registerVar(surface.size)
    for (const node of nodes) this.registerVar(node.position)
  }

  protected override doGetDrawBounds(): RectBounds {
    return new RectBounds(-1e6, -1e6, 2e6, 2e6)
  }

  protected override doDraw(context: CanvasRenderingContext2D): void {
    const dpr = scene.dpr.value
    const size = surface.size.value
    const width = size.width / dpr
    const height = size.height / dpr
    const zoom = camera.currentZoom.value
    const f = focus.value
    const shown: GraphNode[] = []
    const candidates: LabelCandidate[] = []
    const obstacles: LabelObstacle[] = []
    for (const node of nodes) {
      const world = node.position.value
      const p = camera.worldToDevice(new Point(world.x, world.y)).divide(dpr)
      const r = node.radius * zoom
      if (p.x < -200 || p.y < -20 || p.x > width + 20 || p.y > height + 20) continue
      // No label covers a node, except the faded ones outside the focused neighbourhood.
      if (!isNear(f, node.id)) continue
      obstacles.push({ x0: p.x - r - 1, y0: p.y - r - 1, x1: p.x + r + 1, y1: p.y + r + 1, id: node.id })
      const hub = isHub(node)
      shown.push(node)
      candidates.push({
        x: p.x,
        y: p.y,
        gap: r + 3,
        width: this.widthOf(context, node, hub),
        height: hub ? 15 : 13,
        placements: ["right", "left"],
        tier:
          node.id === selected.value ? "selected" : node.id === hovered.value ? "hovered" : f !== null || hub ? "important" : "normal",
        rank: node.neighbours.size,
        id: node.id,
      })
    }
    const placed = this.placer.place(candidates, { obstacles, bounds: { x0: 0, y0: 0, x1: width, y1: height }, padding: 2 })
    this.placed = placed.length
    context.textBaseline = "middle"
    context.lineJoin = "round"
    context.lineWidth = 4
    context.strokeStyle = "rgba(14, 17, 23, 0.85)"
    for (const label of placed) {
      const node = shown[label.index]
      context.font = isHub(node) ? HUB_FONT : LABEL_FONT
      const y = label.y + label.height / 2
      // A halo in the background colour keeps a label readable over the edges.
      context.strokeText(node.label, label.x, y)
      context.fillStyle = node.id === selected.value || node.id === hovered.value ? "#ffffff" : "#dfe6f2"
      context.fillText(node.label, label.x, y)
    }
  }

  private widthOf(context: CanvasRenderingContext2D, node: GraphNode, hub: boolean): number {
    let width = this.widths.get(node.id)
    if (width === undefined) {
      context.font = hub ? HUB_FONT : LABEL_FONT
      width = context.measureText(node.label).width
      this.widths.set(node.id, width)
    }
    return width
  }
}

const labels = new GraphLabels()
labelLayer.add(labels)

// An info card fixed to the screen, in its own layer without the camera. A layout's background
// covers its content box, so the padding goes on the inner layout.
const card = new Container({
  location: new Point(16, 16),
  visible: focus.map(f => f !== null),
  background: new RoundedRectangleView({
    viewBox: ViewBox.stretch(),
    radius: 10,
    fillColor: "rgba(22, 27, 36, 0.92)",
    strokeColor: "#2a3342",
    lineWidth: 1,
  }),
  child: new LinearLayout({
    padding: { horizontal: 14, vertical: 10 },
    gap: 4,
    children: [
      new TextView({
        text: focus.map(f => (f === null ? "" : nodes[f].label)),
        font: { size: 15, weight: 700, family: "system-ui, sans-serif" },
        color: focus.map(f => (f === null ? "#fff" : clusterColors[nodes[f].cluster])),
      }),
      new TextView({
        text: focus.map(f =>
          f === null ? "" : `${nodes[f].neighbours.size} neighbours · cluster ${clusterNames[nodes[f].cluster]}`,
        ),
        font: { size: 12, family: "system-ui, sans-serif" },
        color: "#8d97a8",
      }),
    ],
  }),
})
overlay.add(card)

// ---------------------------------------------------------------------------------------------
// Input: zoom and pan, dragging nodes, Esc.
// ---------------------------------------------------------------------------------------------

attachZoomPan(scene, surface, {
  wheel: "zoom",
  minZoom: 0.15,
  maxZoom: 6,
  // A press on a node drags the node instead of panning.
  shouldPanStart: () => hovered.value === null,
  inertia: true,
})

let dragged: GraphNode | null = null
scene.pointerObserver.onPointerDown.subscribe(event => {
  if (hovered.value !== null && event.isPrimary) {
    dragged = nodes[hovered.value]
    dragged.pinned = true
  }
})
scene.pointerObserver.onPointerMove.subscribe(event => {
  if (!dragged) return
  dragged.position.value = camera.cssToWorld(event.viewportPosition)
  reheat(0.3)
})
const endDrag = () => {
  if (dragged) dragged.pinned = false
  dragged = null
}
scene.pointerObserver.onPointerUp.subscribe(endDrag)
scene.pointerObserver.onPointerCancel.subscribe(endDrag)
scene.keyboardObserver.onKeyDown.subscribe(event => {
  if (event.key === "Escape") {
    selected.value = null
    event.preventDefault()
  }
})

// ---------------------------------------------------------------------------------------------
// The force simulation. It holds the frame loop only while it is moving; once it settles the page
// draws nothing until something changes (see the frame counter in the top bar).
// ---------------------------------------------------------------------------------------------

let heat = 1
let release: (() => void) | null = null

function tick(): void {
  const k = heat
  const count = nodes.length
  const xs = nodes.map(n => n.position.value.x)
  const ys = nodes.map(n => n.position.value.y)
  for (let i = 0; i < count; i++) {
    const a = nodes[i]
    let fx = -xs[i] * 0.004
    let fy = -ys[i] * 0.004
    for (let j = 0; j < count; j++) {
      if (i === j) continue
      const dx = xs[i] - xs[j]
      const dy = ys[i] - ys[j]
      const d2 = dx * dx + dy * dy + 25
      if (d2 > 90000) continue
      const push = 900 / d2
      fx += dx * push * 0.1
      fy += dy * push * 0.1
    }
    for (const j of a.neighbours) {
      const dx = xs[j] - xs[i]
      const dy = ys[j] - ys[i]
      const d = Math.hypot(dx, dy) || 1
      const pull = (d - 46) * 0.02
      fx += (dx / d) * pull
      fy += (dy / d) * pull
    }
    a.vx = (a.vx + fx * k) * 0.82
    a.vy = (a.vy + fy * k) * 0.82
  }
  for (let i = 0; i < count; i++) {
    const node = nodes[i]
    if (node.pinned) continue
    if (Math.abs(node.vx) + Math.abs(node.vy) < 0.002) continue
    node.position.value = new Point(xs[i] + node.vx, ys[i] + node.vy)
  }
}

function reheat(to: number): void {
  heat = Math.max(heat, to)
  if (release) return
  release = scene.scheduler.acquireAutoUpdate()
}

scene.scheduler.onUpdate.subscribe(() => {
  if (!release) return
  tick()
  heat *= 0.985
  if (heat < 0.02 && !dragged) {
    release()
    release = null
  }
})

// Settle most of the layout before the first frame, then fit it to the screen and let it finish live.
for (let i = 0; i < 220; i++) tick()
heat = 0.5
fitToScreen()
reheat(0.5)

function fitToScreen(): void {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const node of nodes) {
    const p = node.position.value
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  camera.fitBounds(new RectBounds(minX, minY, maxX - minX, maxY - minY), { padding: 60 })
}

function pickWeighted(weights: number[]): number {
  const total = weights.reduce((sum, w) => sum + w, 0)
  let r = random() * total
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i]
    if (r <= 0) return i
  }
  return weights.length - 1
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

// For the screenshot script: where the biggest hub is on the page.
Object.assign(window, {
  __demo: {
    hubScreenPoint() {
      // A mid-sized hub, so its neighbourhood is readable.
      const score = (n: GraphNode) => -Math.abs(n.neighbours.size - 9)
      const hub = nodes.reduce((a, b) => (score(b) > score(a) ? b : a))
      const p = hub.position.value
      const screen = camera.worldToDevice(new Point(p.x, p.y)).divide(scene.dpr.value)
      const rect = page.canvas.getBoundingClientRect()
      return { x: rect.left + screen.x, y: rect.top + screen.y }
    },
    state: () => ({ hovered: hovered.value, zoom: camera.currentZoom.value, labels: labels.placed }),
  },
})
