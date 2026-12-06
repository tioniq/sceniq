// Builds the demos, serves the build, and captures each demo with Playwright into docs/screenshots
// at 1280×800, plus a short animated GIF of the animation demo.
//
//   npm run screenshots              all demos
//   npm run screenshots -- graph map only these; gif only the GIF
//
// Playwright is not a dependency of the package. The script uses `playwright` or `playwright-core`
// if either resolves from here; otherwise set PLAYWRIGHT_MODULE to the folder of an installed copy
// (for example another project's node_modules/playwright). Its browsers must be installed.
import { mkdir, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build, preview } from "vite"

const here = dirname(fileURLToPath(import.meta.url))
const out = resolve(here, "../docs/screenshots")
const config = resolve(here, "vite.config.ts")
const viewport = { width: 1280, height: 800 }

/** What to capture: the page, how long to let it run first, and what to do before the shot. */
const shots = [
  { id: "graph", wait: 4500, act: graphHover },
  { id: "map", name: "map-overview", wait: 1500 },
  { id: "map", wait: 1500, act: mapZoom },
  { id: "chart", wait: 1200, act: chartHover },
  { id: "text", wait: 1200 },
  { id: "animation", wait: 2950 },
  { id: "index", path: "", wait: 600 },
]

async function loadPlaywright() {
  for (const name of ["playwright", "playwright-core"]) {
    try {
      return await import(name)
    } catch {}
  }
  const dir = process.env.PLAYWRIGHT_MODULE
  if (dir) {
    return await import(pathToFileURL(join(dir, "index.mjs")).href)
  }
  throw new Error("Playwright not found: install playwright, or set PLAYWRIGHT_MODULE to an installed copy")
}

const only = process.argv.slice(2)
const selected = only.length > 0 ? shots.filter(s => only.includes(s.id)) : shots

const { chromium } = await loadPlaywright()
await build({ configFile: config, logLevel: "warn" })
const server = await preview({ configFile: config, preview: { port: 5297, strictPort: false, open: false } })
const base = server.resolvedUrls.local[0]
await mkdir(out, { recursive: true })
const browser = await chromium.launch()
try {
  for (const shot of selected) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", message => (message.type() === "error" || process.env.DEBUG) && errors.push(message.text()))
    await page.goto(`${base}${shot.path ?? `${shot.id}/`}`, { waitUntil: "networkidle" })
    await page.waitForTimeout(shot.wait)
    if (shot.act) await shot.act(page)
    const file = join(out, `${shot.name ?? shot.id}.png`)
    await page.screenshot({ path: file })
    console.log(`${file}${errors.length ? `  (errors: ${errors.join(" | ")})` : ""}`)
    await page.close()
  }
  if (only.length === 0 || only.includes("gif")) {
    await recordGif(browser, "animation")
  }
} finally {
  await browser.close()
  await new Promise(done => server.httpServer.close(done))
}

/**
 * Records the canvas of demo `id` into docs/screenshots/<id>.gif: `frames` frames about `interval`
 * milliseconds apart, scaled to `width` pixels wide.
 */
async function recordGif(browser, id, { frames = 48, interval = 70, width = 900, settle = 400 } = {}) {
  const gifenc = await import("gifenc")
  const { GIFEncoder, quantize, applyPalette } = gifenc.default ?? gifenc
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  await page.goto(`${base}${id}/`, { waitUntil: "networkidle" })
  await page.waitForTimeout(settle)
  const gif = GIFEncoder()
  let size = null
  let last = Date.now()
  for (let i = 0; i < frames; i++) {
    const frame = await page.evaluate(targetWidth => {
      const source = document.querySelector("canvas")
      const scale = targetWidth / source.clientWidth
      const canvas = document.createElement("canvas")
      canvas.width = Math.round(source.clientWidth * scale)
      canvas.height = Math.round(source.clientHeight * scale)
      const context = canvas.getContext("2d")
      context.fillStyle = getComputedStyle(document.documentElement).backgroundColor
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(source, 0, 0, canvas.width, canvas.height)
      const data = context.getImageData(0, 0, canvas.width, canvas.height).data
      let binary = ""
      for (let k = 0; k < data.length; k += 0x8000) {
        binary += String.fromCharCode.apply(null, data.subarray(k, k + 0x8000))
      }
      return { width: canvas.width, height: canvas.height, data: btoa(binary) }
    }, width)
    size = frame
    const rgba = new Uint8Array(Buffer.from(frame.data, "base64"))
    const palette = quantize(rgba, 256)
    const now = Date.now()
    gif.writeFrame(applyPalette(rgba, palette), frame.width, frame.height, {
      palette,
      delay: i === 0 ? interval : Math.max(interval, now - last),
    })
    last = now
    await page.waitForTimeout(interval)
  }
  gif.finish()
  const file = join(out, `${id}.gif`)
  await writeFile(file, gif.bytes())
  await page.close()
  console.log(`${file}  (${size.width}×${size.height}, ${frames} frames, ${Math.round((await stat(file)).size / 1024)} KB)`)
}

async function graphHover(page) {
  // Hover a hub so its neighbourhood lights up.
  const point = await page.evaluate(() => window.__demo?.hubScreenPoint?.())
  if (point) {
    // Zoom in a little around the hub first, so labels have room.
    await page.mouse.move(point.x, point.y)
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -200)
      await page.waitForTimeout(60)
    }
    await page.waitForTimeout(600)
    const near = await page.evaluate(() => window.__demo?.hubScreenPoint?.())
    await page.mouse.move(near.x - 30, near.y - 30)
    await page.mouse.move(near.x, near.y, { steps: 4 })
    await page.waitForTimeout(400)
    if (process.env.DEBUG) console.log(point, await page.evaluate(() => window.__demo.state()))
  }
}

async function mapZoom(page) {
  const point = await page.evaluate(() => window.__demo?.zoomPoint?.())
  if (!point) return
  await page.mouse.move(point.x, point.y)
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, -240)
    await page.waitForTimeout(60)
  }
  await page.waitForTimeout(1200)
  // Mark two tiles with clicks, then hover a third so its outline shows.
  for (const dx of [-130, -88]) {
    await page.mouse.click(point.x + dx, point.y + 130)
    await page.waitForTimeout(80)
  }
  await page.mouse.move(point.x - 46, point.y + 130, { steps: 3 })
  await page.waitForTimeout(300)
}

async function chartHover(page) {
  const point = await page.evaluate(() => window.__demo?.hoverPoint?.())
  if (point) {
    await page.mouse.move(point.x, point.y)
    await page.waitForTimeout(300)
  }
}
