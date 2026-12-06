// The page around each demo: navigation, a description, the demo's own source, and a counter of
// the frames drawn, which shows that an idle scene draws nothing. None of this is needed to use
// sceniq; the demos themselves are in */main.ts.
import { defaultScheduler, FrameStatsMonitor, type Scene } from "@tioniq/sceniq"
import "./style.css"

export interface DemoPageOptions {
  readonly id: string
  readonly title: string
  readonly description: string
  /** The demo's own source, shown beside it. */
  readonly source: string
  /** A line of help: how to drive the demo. */
  readonly hint?: string
}

export interface DemoPage {
  /** Where the demo's canvas goes; it fills the area. */
  readonly host: HTMLElement
  /** A canvas already in `host`. */
  readonly canvas: HTMLCanvasElement
  /** A strip above the canvas for the demo's controls; hidden until something is added. */
  readonly controls: HTMLElement
  /** Shows the scene's frame statistics in the top bar: fps, frame time and the layers that redrew. */
  watch(scene: Scene): void
}

export const demos = [
  { id: "graph", title: "Node graph" },
  { id: "map", title: "50k-shape map" },
  { id: "chart", title: "Time-series chart" },
  { id: "text", title: "Text playground" },
  { id: "animation", title: "Animations" },
] as const

export function createDemoPage(options: DemoPageOptions): DemoPage {
  document.title = `${options.title} · sceniq`
  const page = element("div", "page")
  const topbar = element("header", "topbar")
  const brand = element("a", "brand") as HTMLAnchorElement
  brand.href = "../"
  brand.innerHTML = "scen<span>iq</span>"
  const nav = element("nav", "nav")
  for (const demo of demos) {
    const link = element("a", demo.id === options.id ? "active" : "") as HTMLAnchorElement
    link.href = `../${demo.id}/`
    link.textContent = demo.title
    nav.append(link)
  }
  const frames = element("div", "frames")
  topbar.append(brand, nav, frames)

  const intro = element("section", "intro")
  const text = element("div", "")
  const title = element("h1", "")
  title.textContent = options.title
  const description = element("p", "")
  description.textContent = options.description
  text.append(title, description)
  if (options.hint) {
    const hint = element("p", "hint")
    hint.textContent = options.hint
    text.append(hint)
  }
  const toggle = element("button", "") as HTMLButtonElement
  toggle.textContent = "Show source"
  intro.append(text, toggle)

  const controls = element("section", "controls")
  controls.style.display = "none"
  new MutationObserver(() => {
    controls.style.display = controls.childElementCount > 0 ? "" : "none"
  }).observe(controls, { childList: true })

  const stage = element("main", "stage")
  const host = element("div", "canvas-host")
  const canvas = document.createElement("canvas")
  host.append(canvas)
  const source = element("aside", "source")
  const pre = element("pre", "")
  pre.textContent = options.source
  source.append(pre)
  stage.append(host, source)
  toggle.addEventListener("click", () => {
    const open = source.classList.toggle("open")
    toggle.textContent = open ? "Hide source" : "Show source"
  })
  if (new URLSearchParams(location.search).has("source")) {
    toggle.click()
  }

  page.append(topbar, intro, controls, stage)
  document.body.append(page)
  const stopCounting = countFrames(frames)
  let monitor: FrameStatsMonitor | null = null
  const watch = (scene: Scene) => {
    stopCounting()
    monitor?.dispose()
    monitor = new FrameStatsMonitor(scene, { interval: 500 })
    monitor.stats.subscribe(stats => {
      frames.innerHTML =
        stats.fps === 0
          ? `idle · <b>0</b> fps · ${stats.frames} frames`
          : `drawing · <b>${stats.fps}</b> fps · ${stats.frameMs.toFixed(1)} ms · ${stats.redrawnLayers.slice(0, 3).join(", ")}`
    })
  }
  return { host, canvas, controls, watch }
}

/**
 * Shows how many frames the scheduler drew in the last second: zero while nothing moves. Replaced by
 * the scene's own statistics once a demo calls `page.watch(scene)`; returns the way to stop.
 */
function countFrames(target: HTMLElement): () => void {
  let count = 0
  let total = 0
  const subscription = defaultScheduler.onUpdate.subscribe(() => {
    count++
    total++
  })
  const show = () => {
    target.innerHTML =
      count === 0 ? `idle · <b>0</b> fps · ${total} frames` : `drawing · <b>${count}</b> fps · ${total} frames`
    count = 0
  }
  show()
  const timer = setInterval(show, 1000)
  return () => {
    clearInterval(timer)
    subscription.dispose()
  }
}

function element(tag: string, className: string): HTMLElement {
  const result = document.createElement(tag)
  if (className) {
    result.className = className
  }
  return result
}
