import {
  type AnimationInterpolator,
  animationInterpolators,
  Color,
  Container,
  type DrawState,
  HorizontalLayout,
  Layout,
  PathView,
  Point,
  polylinePath,
  RoundedRectangleView,
  Scene,
  Size,
  TextView,
  tween,
  VerticalLayout,
  View,
  ViewBox,
} from "@tioniq/sceniq"
import { createVar, type Var, type Vary } from "@tioniq/eventiq"
import { createDemoPage } from "../shared/page"
import source from "./main.ts?raw"

const page = createDemoPage({
  id: "animation",
  title: "Animations",
  description:
    "About sixty objects animated by tween(variable, to, { duration, easing }). A tween sets an eventiq variable once per frame, " +
    "and the views bound to it redraw; nothing else does. The rows compare the interpolators, the grid runs waves of " +
    "scale, rotation and colour tweens, the cards replay an overshooting entrance, and the planets are drawn procedurally. " +
    "Pause everything and the frame counter drops to zero.",
  source,
})

const scene = new Scene(page.canvas.getContext("2d")!)
page.watch(scene)
const layer = scene.createSurface().createLayer(0, { name: "shapes", attachCamera: false })
const scheduler = scene.scheduler
let running = true
const titleFont = { size: 13, weight: 700, family: "system-ui, sans-serif" } as const
const labelFont = { size: 12, family: "system-ui, sans-serif" } as const

// ---------------------------------------------------------------------------------------------
// 1. Interpolators: a ball per easing, and the easing's curve traced as it runs.
// ---------------------------------------------------------------------------------------------

const easings: [string, AnimationInterpolator][] = [
  ["linear", animationInterpolators.linear],
  ["easeIn", animationInterpolators.easeIn],
  ["easeOut", animationInterpolators.easeOut],
  ["easeInOut", animationInterpolators.easeInOut],
  ["bounce", animationInterpolators.bounce],
  ["overshoot", animationInterpolators.overshoot],
]
const TRACK = 250
const CURVE = new Size(64, 40)
const rows = easings.map(([name, easing], i) => {
  const hue = 200 + i * 28
  const color = `hsl(${hue} 80% 65%)`
  /** Linear time, 0 to 1; and the eased value, which is what the ball shows. */
  const time = createVar(0)
  const value = createVar(0)
  const curve = new Layout({
    viewBox: ViewBox.strictSize(CURVE),
    children: [
      new RoundedRectangleView({ viewBox: ViewBox.stretch(), fillColor: "#161b24", strokeColor: "#2a3342", lineWidth: 1, radius: 6 }),
      new PathView({
        path: polylinePath(
          Array.from({ length: 41 }, (_, k) => curvePoint(k / 40, easing.interpolate(k / 40))),
        ),
        strokeColor: "#4a5568",
        lineWidth: 1.5,
        hittable: false,
      }),
      new RoundedRectangleView({
        size: new Size(8, 8),
        radius: 4,
        fillColor: color,
        // Where the run is on the easing's curve.
        location: time.map(t => curvePoint(t, easing.interpolate(t)).shift(-4, -4)),
      }),
    ],
  })
  const track = new Layout({
    viewBox: ViewBox.strictSize(new Size(TRACK + 24, 24)),
    children: [
      new RoundedRectangleView({ location: new Point(0, 10), size: new Size(TRACK + 24, 4), radius: 2, fillColor: "#232b38" }),
      new RoundedRectangleView({
        size: new Size(24, 24),
        radius: 12,
        fillColor: color,
        location: value.map(v => new Point(v * TRACK, 0)),
      }),
    ],
  })
  return {
    time,
    value,
    easing,
    view: new HorizontalLayout({
      gap: 16,
      verticalAlign: "center",
      children: [
        new TextView({ text: name, viewBox: ViewBox.strictSize(new Size(72, 16)), font: labelFont, color: "#c9d1e0" }),
        curve,
        track,
      ],
    }),
  }
})

function curvePoint(t: number, v: number): Point {
  // The curve box, with room above and below for overshoot.
  return new Point(4 + t * (CURVE.width - 8), CURVE.height - 8 - v * (CURVE.height - 16))
}

function runRows(): void {
  for (const row of rows) {
    const to = row.value.value < 0.5 ? 1 : 0
    tween(row.time, 1, { from: 0, duration: 1400, scheduler })
    tween(row.value, to, { duration: 1400, easing: row.easing, scheduler })
  }
  // Back and forth, with a pause at each end.
  setTimeout(() => running && runRows(), 2200)
}

// ---------------------------------------------------------------------------------------------
// 2. A grid of tiles: waves of scale, rotation and colour tweens spreading from a random tile.
// ---------------------------------------------------------------------------------------------

const GRID = 6
const TILE = 40
const GAP = 12
interface Tile {
  readonly scale: Vary<number>
  readonly rotation: Vary<number>
  readonly color: Vary<Color>
  readonly column: number
  readonly row: number
}
const tiles: Tile[] = []
const grid = new Layout({
  viewBox: ViewBox.strictSize(new Size(GRID * (TILE + GAP), GRID * (TILE + GAP))),
  children: Array.from({ length: GRID * GRID }, (_, i) => {
    const tile: Tile = {
      scale: createVar(1),
      rotation: createVar(0),
      color: createVar(Color.fromHsl(190 + (i % 7) * 6, 0.65, 0.55)),
      column: i % GRID,
      row: Math.floor(i / GRID),
    }
    tiles.push(tile)
    return new RoundedRectangleView({
      location: new Point(tile.column * (TILE + GAP) + GAP / 2, tile.row * (TILE + GAP) + GAP / 2),
      size: new Size(TILE, TILE),
      radius: 9,
      fillColor: tile.color,
      scale: tile.scale,
      rotation: tile.rotation,
    })
  }),
})

let waveHue = 190
function wave(): void {
  const origin = tiles[Math.floor(Math.random() * tiles.length)]
  waveHue = (waveHue + 47) % 360
  for (const tile of tiles) {
    const distance = Math.hypot(tile.column - origin.column, tile.row - origin.row)
    setTimeout(() => {
      tween(tile.scale, 1.28, {
        duration: 220,
        easing: animationInterpolators.easeOut,
        scheduler,
        onFinished: () => tween(tile.scale, 1, { duration: 520, easing: animationInterpolators.overshoot, scheduler }),
      })
      tween(tile.rotation, tile.rotation.value + Math.PI / 2, {
        duration: 700,
        easing: animationInterpolators.overshoot,
        scheduler,
      })
      tween(tile.color, Color.fromHsl((waveHue + distance * 9) % 360, 0.7, 0.58), { duration: 600, scheduler })
    }, distance * 75)
  }
  setTimeout(() => running && wave(), 2600)
}

// ---------------------------------------------------------------------------------------------
// 3. Cards with procedurally drawn art, entering with an overshoot.
// ---------------------------------------------------------------------------------------------

/** A generative picture: overlapping translucent circles on a gradient, from a seed. */
class ArtView extends View {
  constructor(private readonly seed: number) {
    super({ viewBox: ViewBox.strictSize(new Size(80, 60)) })
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const { width, height } = state.localBounds
    const rand = mulberry32(this.seed)
    const hue = Math.floor(rand() * 360)
    const gradient = context.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, `hsl(${hue} 60% 30%)`)
    gradient.addColorStop(1, `hsl(${(hue + 60) % 360} 60% 18%)`)
    context.save()
    context.beginPath()
    context.roundRect(0, 0, width, height, 8)
    context.clip()
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
    for (let i = 0; i < 9; i++) {
      context.fillStyle = `hsla(${(hue + rand() * 120) % 360} 85% 65% / 0.45)`
      context.beginPath()
      context.arc(rand() * width, rand() * height, 6 + rand() * 22, 0, Math.PI * 2)
      context.fill()
    }
    context.restore()
  }
}

const cardNames = ["Aurora", "Basalt", "Cobalt", "Dune", "Ember"]
const cards = cardNames.map((name, i) => {
  const offset = createVar(new Point(0, 0))
  const alpha = createVar(1)
  return {
    offset,
    alpha,
    view: new Container({
      location: offset,
      alpha,
      background: new RoundedRectangleView({
        viewBox: ViewBox.stretch(),
        radius: 12,
        fillColor: "#1d2430",
        strokeColor: "#2a3342",
        lineWidth: 1,
      }),
      child: new VerticalLayout({
        padding: 8,
        gap: 8,
        children: [
          new ArtView(i * 31 + 4),
          new TextView({ text: name, font: { size: 12, weight: 600, family: "system-ui, sans-serif" }, color: "#e6e9ef" }),
        ],
      }),
    }),
  }
})

function enterCards(): void {
  cards.forEach((card, i) => {
    card.offset.value = new Point(0, 70)
    card.alpha.value = 0
    setTimeout(() => {
      tween(card.offset, Point.zero, { duration: 650, easing: animationInterpolators.overshoot, scheduler })
      tween(card.alpha, 1, { duration: 400, scheduler })
    }, i * 110)
  })
}

// ---------------------------------------------------------------------------------------------
// 4. Planets: procedurally shaded spheres on orbits, moved every frame while running.
// ---------------------------------------------------------------------------------------------

class PlanetView extends View {
  constructor(
    location: Var<Point>,
    private readonly radius: number,
    private readonly hue: number,
    private readonly ring: boolean,
  ) {
    super({ location, viewBox: ViewBox.strictSize(new Size(radius * 2, radius * 2)) })
  }

  protected override doDraw(context: CanvasRenderingContext2D): void {
    const r = this.radius
    const shade = context.createRadialGradient(r * 0.7, r * 0.6, r * 0.1, r, r, r)
    shade.addColorStop(0, `hsl(${this.hue} 80% 75%)`)
    shade.addColorStop(0.7, `hsl(${this.hue} 60% 45%)`)
    shade.addColorStop(1, `hsl(${this.hue} 60% 22%)`)
    context.fillStyle = shade
    context.beginPath()
    context.arc(r, r, r, 0, Math.PI * 2)
    context.fill()
    if (this.ring) {
      context.strokeStyle = `hsla(${this.hue + 30} 70% 80% / 0.7)`
      context.lineWidth = Math.max(1.5, r * 0.18)
      context.beginPath()
      context.ellipse(r, r, r * 1.7, r * 0.45, -0.35, 0, Math.PI * 2)
      context.stroke()
    }
  }
}

const SYSTEM = new Size(300, 300)
const center = new Point(SYSTEM.width / 2, SYSTEM.height / 2)
const clock = createVar(0)
const planets = Array.from({ length: 8 }, (_, i) => {
  const orbit = 36 + i * 14
  const radius = 4 + ((i * 5) % 7)
  const speed = 0.9 / Math.sqrt(orbit / 40)
  const phase = i * 1.7
  return new PlanetView(
    clock.map(t => {
      const angle = phase + t * speed
      return new Point(center.x + Math.cos(angle) * orbit - radius, center.y + Math.sin(angle) * orbit * 0.55 - radius)
    }),
    radius,
    (i * 43 + 20) % 360,
    i === 5,
  )
})
const system = new Layout({
  viewBox: ViewBox.strictSize(SYSTEM),
  children: [
    new PathView({
      path: Array.from({ length: 8 }, (_, i) => {
        const orbit = 36 + i * 14
        return polylinePath(
          Array.from({ length: 64 }, (_, k) => {
            const a = (k / 64) * Math.PI * 2
            return new Point(center.x + Math.cos(a) * orbit, center.y + Math.sin(a) * orbit * 0.55)
          }),
          true,
        )
      }).flat(),
      strokeColor: "#232b38",
      hittable: false,
    }),
    new PlanetView(createVar(center.shift(-18, -18)), 18, 45, false),
    ...planets,
  ],
})

let releaseClock: (() => void) | null = null
scheduler.onUpdate.subscribe(() => {
  if (releaseClock) clock.value = performance.now() / 1000
})

// ---------------------------------------------------------------------------------------------
// Layout of the page, and the controls.
// ---------------------------------------------------------------------------------------------

const section = (title: string, ...children: View[]) =>
  new VerticalLayout({
    gap: 12,
    children: [new TextView({ text: title, font: titleFont, color: "#e6e9ef" }), ...children],
  })

layer.add(
  new HorizontalLayout({
    location: new Point(28, 22),
    gap: 36,
    children: [
      new VerticalLayout({
        gap: 26,
        children: [
          section("Interpolators", new VerticalLayout({ gap: 10, children: rows.map(row => row.view) })),
          section("Entrance with overshoot", new HorizontalLayout({ gap: 14, children: cards.map(card => card.view) })),
        ],
      }),
      section("Waves of tweens", grid),
      section("Procedural planets", system),
    ],
  }),
)

function start(): void {
  running = true
  releaseClock = scheduler.acquireAutoUpdate()
  runRows()
  wave()
}

function stop(): void {
  running = false
  releaseClock?.()
  releaseClock = null
}

const pause = document.createElement("button")
pause.textContent = "Pause"
pause.addEventListener("click", () => {
  if (running) stop()
  else start()
  pause.textContent = running ? "Pause" : "Resume"
})
const replay = document.createElement("button")
replay.textContent = "Replay the cards"
replay.addEventListener("click", enterCards)
page.controls.append(pause, replay)

start()
enterCards()

function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
