import {
  animationInterpolators,
  Container,
  HorizontalLayout,
  LinearLayout,
  PathView,
  type PathCommand,
  Point,
  polylinePath,
  RoundedRectangleView,
  Scene,
  Size,
  TextView,
  tween,
  ViewBox,
} from "@tioniq/sceniq"
import { createVar, type Var } from "@tioniq/eventiq"
import { createDemoPage } from "../shared/page"
import source from "./main.ts?raw"

const page = createDemoPage({
  id: "chart",
  title: "Time-series chart",
  description:
    "Three years of daily temperatures for three made-up towns. The visible time range is one variable; the lines, the grid, " +
    "the tick labels and the crosshair are all derived from it and from the canvas size, so panning sets one value and everything " +
    "that depends on it redraws. The legend is a LinearLayout of clickable rows that toggle the series.",
  source,
  hint: "Drag to pan · wheel to zoom the time axis · hover for values · click a legend entry to toggle it",
})

// ---------------------------------------------------------------------------------------------
// Data: seasonal curves with weather noise, the same on every load.
// ---------------------------------------------------------------------------------------------

const DAYS = 3 * 365 + 1
const START = Date.UTC(2023, 0, 1)
const DAY_MS = 86_400_000
const random = mulberry32(3)
const series = [
  { name: "Northport", color: "#6aa8ff", mean: 8, swing: 11, noise: 3.2 },
  { name: "Eastvale", color: "#ffb86b", mean: 13, swing: 9, noise: 2.6 },
  { name: "Southbay", color: "#7ee0a1", mean: 19, swing: 6, noise: 2.0 },
].map(s => {
  const values: number[] = []
  let weather = 0
  for (let day = 0; day < DAYS; day++) {
    weather = weather * 0.82 + (random() - 0.5) * s.noise
    values.push(s.mean - s.swing * Math.cos(((day - 18) / 365) * Math.PI * 2) + weather)
  }
  return { ...s, values, enabled: createVar(true) }
})
const Y_MIN = -15
const Y_MAX = 35

// ---------------------------------------------------------------------------------------------
// State: the visible range in days, the canvas size, the hovered day.
// ---------------------------------------------------------------------------------------------

interface Range {
  readonly start: number
  readonly end: number
}

const full: Range = { start: 0, end: DAYS - 1 }
const range = createVar<Range>({ start: DAYS - 1 - 240, end: DAYS - 1 })
const hoverDay = createVar<number | null>(null)
const pointer = createVar(Point.zero)

const scene = new Scene(page.canvas.getContext("2d")!)
page.watch(scene)
/** The canvas size in CSS pixels; the layers below are fixed to the screen, so that is their unit. */
const size = scene.size.with(scene.dpr).map(([s, dpr]) => s.scale(1 / dpr))
const margin = { left: 56, right: 28, top: 64, bottom: 44 }
const plot = size.map(s => ({
  left: margin.left,
  top: margin.top,
  width: Math.max(10, s.width - margin.left - margin.right),
  height: Math.max(10, s.height - margin.top - margin.bottom),
}))
type Plot = typeof plot.value
const xOf = (p: Plot, r: Range, day: number) => p.left + ((day - r.start) / (r.end - r.start)) * p.width
const yOf = (p: Plot, value: number) => p.top + ((Y_MAX - value) / (Y_MAX - Y_MIN)) * p.height
const view = plot.with(range)

const surface = scene.createSurface()
const grid = surface.createLayer(0, { name: "grid", attachCamera: false })
const lines = surface.createLayer(1, { name: "lines", attachCamera: false })
const overlay = surface.createLayer(2, { name: "crosshair", attachCamera: false })

// ---------------------------------------------------------------------------------------------
// Axes and ticks: a fixed pool of labels whose text, place and visibility follow the ticks.
// ---------------------------------------------------------------------------------------------

const monthShort = new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" })
const monthYear = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" })
const dayMonth = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" })
const fullDate = new Intl.DateTimeFormat("en", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
const dateOf = (day: number) => new Date(START + Math.round(day) * DAY_MS)

interface Tick {
  readonly x: number
  readonly label: string
}

const xTicks: Var<Tick[]> = view.map(([p, r]) => {
  const span = r.end - r.start
  const ticks: Tick[] = []
  if (span <= 70) {
    // Weekly, on Mondays.
    for (let day = Math.ceil(r.start); day <= r.end; day++) {
      if (dateOf(day).getUTCDay() === 1) ticks.push({ x: xOf(p, r, day), label: dayMonth.format(dateOf(day)) })
    }
    return ticks
  }
  const monthStep = span <= 420 ? 1 : 3
  const first = dateOf(r.start)
  let year = first.getUTCFullYear()
  let month = first.getUTCMonth() + 1
  for (;;) {
    if (month > 11) {
      year += Math.floor(month / 12)
      month %= 12
    }
    const day = (Date.UTC(year, month, 1) - START) / DAY_MS
    if (day > r.end) break
    if (month % monthStep === 0) {
      const label = month === 0 || monthStep > 1 ? monthYear.format(dateOf(day)) : monthShort.format(dateOf(day))
      ticks.push({ x: xOf(p, r, day), label })
    }
    month++
  }
  return ticks
})

const axisColor = "#3a4558"
const labelColor = "#8d97a8"
const font = { size: 11, family: "system-ui, sans-serif" }

grid.add(
  new PathView({
    // Vertical grid lines at the x ticks, horizontal ones every 5 °C.
    path: plot.with(xTicks).map(([p, ticks]) => {
      const path: PathCommand[] = []
      for (const tick of ticks) {
        path.push({ type: "M", to: new Point(tick.x, p.top) }, { type: "L", to: new Point(tick.x, p.top + p.height) })
      }
      for (let v = Y_MIN; v <= Y_MAX; v += 5) {
        const y = yOf(p, v)
        path.push({ type: "M", to: new Point(p.left, y) }, { type: "L", to: new Point(p.left + p.width, y) })
      }
      return path
    }),
    strokeColor: "#1f2633",
    lineWidth: 1,
    hittable: false,
  }),
)
grid.add(
  new PathView({
    path: plot.map(p =>
      polylinePath([new Point(p.left, p.top), new Point(p.left, p.top + p.height), new Point(p.left + p.width, p.top + p.height)]),
    ),
    strokeColor: axisColor,
    lineWidth: 1.5,
    hittable: false,
  }),
)
const zeroLine = new PathView({
  path: plot.map(p => polylinePath([new Point(p.left, yOf(p, 0)), new Point(p.left + p.width, yOf(p, 0))])),
  strokeColor: "#4a5568",
  lineDash: [4, 4],
  hittable: false,
})
grid.add(zeroLine)

const MAX_X_LABELS = 40
for (let i = 0; i < MAX_X_LABELS; i++) {
  const tick = xTicks.map(ticks => ticks[i] ?? null)
  grid.add(
    new TextView({
      text: tick.map(t => t?.label ?? ""),
      // Centred under the tick: 60 wide, aligned in the middle.
      viewBox: ViewBox.strictSize(new Size(60, 16)),
      align: "center",
      location: tick.with(plot).map(([t, p]) => new Point((t?.x ?? 0) - 30, p.top + p.height + 8)),
      visible: tick.with(plot).map(([t, p]) => t !== null && t.x >= p.left - 1 && t.x <= p.left + p.width + 1),
      font,
      color: labelColor,
    }),
  )
}
for (let v = Y_MIN; v <= Y_MAX; v += 5) {
  grid.add(
    new TextView({
      text: `${v}°`,
      viewBox: ViewBox.strictSize(new Size(40, 16)),
      align: "right",
      location: plot.map(p => new Point(p.left - 46, yOf(p, v) - 8)),
      font,
      color: labelColor,
    }),
  )
}

// ---------------------------------------------------------------------------------------------
// The series: one PathView each, its path computed from the visible range.
// ---------------------------------------------------------------------------------------------

for (const s of series) {
  lines.add(
    new PathView({
      path: view.map(([p, r]) => {
        const points: Point[] = []
        const first = Math.max(0, Math.floor(r.start))
        const last = Math.min(DAYS - 1, Math.ceil(r.end))
        for (let day = first; day <= last; day++) {
          points.push(new Point(xOf(p, r, day), yOf(p, s.values[day])))
        }
        // Cut the ends at the plot's edges.
        clipEnd(points, 0, 1, p.left)
        clipEnd(points, points.length - 1, points.length - 2, p.left + p.width)
        return polylinePath(points)
      }),
      strokeColor: s.color,
      lineWidth: 1.8,
      lineJoin: "round",
      visible: s.enabled,
      hittable: false,
    }),
  )
}

function clipEnd(points: Point[], index: number, neighbour: number, x: number): void {
  const a = points[index]
  const b = points[neighbour]
  if (!a || !b || a.x === b.x) return
  if ((index === 0 && a.x < x) || (index > 0 && a.x > x)) {
    const t = (x - b.x) / (a.x - b.x)
    points[index] = new Point(x, b.y + (a.y - b.y) * t)
  }
}

// ---------------------------------------------------------------------------------------------
// Crosshair, dots and a tooltip that follow the hovered day.
// ---------------------------------------------------------------------------------------------

overlay.add(
  new PathView({
    path: view.with(hoverDay).map(([[p, r], day]) =>
      day === null ? [] : polylinePath([new Point(xOf(p, r, day), p.top), new Point(xOf(p, r, day), p.top + p.height)]),
    ),
    strokeColor: "rgba(230, 233, 239, 0.35)",
    visible: hoverDay.map(d => d !== null),
    hittable: false,
  }),
)
for (const s of series) {
  overlay.add(
    new RoundedRectangleView({
      size: new Size(10, 10),
      radius: 5,
      fillColor: s.color,
      strokeColor: "#0f1218",
      lineWidth: 2,
      visible: hoverDay.with(s.enabled).map(([d, on]) => d !== null && on),
      location: view.with(hoverDay).map(([[p, r], day]) =>
        day === null ? Point.zero : new Point(xOf(p, r, day) - 5, yOf(p, s.values[day]) - 5),
      ),
    }),
  )
}

const tooltip = new Container({
  visible: hoverDay.map(d => d !== null),
  location: pointer.with(size).map(([p, s]) => new Point(p.x + 210 > s.width ? p.x - 200 : p.x + 16, Math.max(8, p.y - 70))),
  background: new RoundedRectangleView({
    viewBox: ViewBox.stretch(),
    radius: 8,
    fillColor: "rgba(22, 27, 36, 0.95)",
    strokeColor: "#2a3342",
    lineWidth: 1,
  }),
  child: new LinearLayout({
    padding: { horizontal: 12, vertical: 9 },
    gap: 5,
    children: [
      new TextView({
        text: hoverDay.map(d => (d === null ? "" : fullDate.format(dateOf(d)))),
        font: { size: 12, weight: 600, family: "system-ui, sans-serif" },
        color: "#e6e9ef",
      }),
      ...series.map(
        s =>
          new HorizontalLayout({
            gap: 8,
            verticalAlign: "center",
            visible: s.enabled,
            children: [
              new RoundedRectangleView({ size: new Size(8, 8), radius: 4, fillColor: s.color }),
              new TextView({
                text: hoverDay.map(d => (d === null ? "" : `${s.name}  ${s.values[d].toFixed(1)} °C`)),
                font: { size: 12, family: "system-ui, sans-serif" },
                color: "#c9d1e0",
              }),
            ],
          }),
      ),
    ],
  }),
})
overlay.add(tooltip)

// ---------------------------------------------------------------------------------------------
// The legend: a horizontal LinearLayout of clickable rows.
// ---------------------------------------------------------------------------------------------

overlay.add(
  new HorizontalLayout({
    location: new Point(margin.left, 18),
    gap: 22,
    children: [
      new TextView({
        text: "Daily mean temperature",
        font: { size: 14, weight: 700, family: "system-ui, sans-serif" },
        color: "#e6e9ef",
      }),
      ...series.map(
        s =>
          new HorizontalLayout({
            gap: 7,
            padding: { horizontal: 2, vertical: 2 },
            verticalAlign: "center",
            clickable: true,
            hoverCursor: "pointer",
            alpha: s.enabled.map(on => (on ? 1 : 0.4)),
            onClick: () => {
              s.enabled.value = !s.enabled.value
            },
            children: [
              new RoundedRectangleView({ size: new Size(12, 12), radius: 3, fillColor: s.color }),
              new TextView({ text: s.name, font: { size: 13, family: "system-ui, sans-serif" }, color: "#c9d1e0" }),
            ],
          }),
      ),
    ],
  }),
)
overlay.add(
  new TextView({
    text: range.map(r => `${dayMonth.format(dateOf(r.start))} ${dateOf(r.start).getUTCFullYear()} – ${dayMonth.format(dateOf(r.end))} ${dateOf(r.end).getUTCFullYear()}`),
    viewBox: ViewBox.strictSize(new Size(260, 18)),
    align: "right",
    location: size.map(s => new Point(s.width - margin.right - 260, 21)),
    font: { size: 12, family: "system-ui, sans-serif" },
    color: labelColor,
  }),
)

// ---------------------------------------------------------------------------------------------
// Input: drag to pan, wheel to zoom about the pointer, arrows, and a reset that tweens the range.
// ---------------------------------------------------------------------------------------------

function setRange(start: number, end: number): void {
  const span = Math.min(full.end - full.start, Math.max(14, end - start))
  const clampedStart = Math.min(Math.max(full.start, start), full.end - span)
  range.value = { start: clampedStart, end: clampedStart + span }
}

const dayAt = (x: number) => {
  const p = plot.value
  const r = range.value
  return r.start + ((x - p.left) / p.width) * (r.end - r.start)
}
const insidePlot = (point: Point) => {
  const p = plot.value
  return point.x >= p.left && point.x <= p.left + p.width && point.y >= p.top && point.y <= p.top + p.height
}

let dragging: number | null = null
const input = scene.pointerObserver
input.onPointerDown.subscribe(e => {
  if (insidePlot(e.viewportPosition)) dragging = e.pointerId
})
input.onPointerMove.subscribe(e => {
  pointer.value = e.viewportPosition
  if (dragging === e.pointerId) {
    const r = range.value
    const shift = (e.movement.x / plot.value.width) * (r.end - r.start)
    setRange(r.start - shift, r.end - shift)
  }
  hoverDay.value = insidePlot(e.viewportPosition)
    ? Math.min(DAYS - 1, Math.max(0, Math.round(dayAt(e.viewportPosition.x))))
    : null
})
input.onPointerUp.subscribe(() => {
  dragging = null
})
input.onPointerLeave.subscribe(() => {
  hoverDay.value = null
})
input.onWheel.subscribe(e => {
  if (!insidePlot(e.viewportPosition)) return
  e.preventDefault()
  const r = range.value
  const anchor = dayAt(e.viewportPosition.x)
  const factor = 2 ** ((e.delta.y + (e.shiftKey ? 0 : 0)) * 0.0015)
  const dx = Math.abs(e.delta.x) > Math.abs(e.delta.y) ? (e.delta.x / plot.value.width) * (r.end - r.start) : 0
  setRange(anchor - (anchor - r.start) * factor + dx, anchor + (r.end - anchor) * factor + dx)
})
scene.keyboardObserver.onKeyDown.subscribe(e => {
  const r = range.value
  const step = (r.end - r.start) * 0.2
  if (e.key === "ArrowLeft") setRange(r.start - step, r.end - step)
  else if (e.key === "ArrowRight") setRange(r.start + step, r.end + step)
  else return
  e.preventDefault()
})

const reset = document.createElement("button")
reset.textContent = "Show all three years"
reset.addEventListener("click", () => {
  tween(range, full, {
    duration: 700,
    easing: animationInterpolators.easeInOut,
    lerp: (a, b, t) => ({ start: a.start + (b.start - a.start) * t, end: a.end + (b.end - a.end) * t }),
  })
})
const lastMonths = document.createElement("button")
lastMonths.textContent = "Last 8 months"
lastMonths.addEventListener("click", () => {
  tween(range, { start: DAYS - 1 - 240, end: DAYS - 1 }, {
    duration: 700,
    easing: animationInterpolators.easeInOut,
    lerp: (a, b, t) => ({ start: a.start + (b.start - a.start) * t, end: a.end + (b.end - a.end) * t }),
  })
})
page.controls.append(reset, lastMonths)

// For the screenshot script: a point inside the plot, two thirds across.
Object.assign(window, {
  __demo: {
    hoverPoint() {
      const p = plot.value
      const rect = page.canvas.getBoundingClientRect()
      return { x: rect.left + p.left + p.width * 0.68, y: rect.top + p.top + p.height * 0.5 }
    },
  },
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
