// Measures ShapeBatch against one view per tile in Chromium: heap after building (after a full GC),
// build time, frame time with every tile on screen and zoomed in, hit tests and per-item updates.
//
//   npm run bench                       50k and 200k tiles as a batch, 50k as views
//   npm run bench -- 50000 batch        one case
//   npm run bench -- 50000 batch 0      one case, with the zoomed-out bitmap cache off
//   npm run bench -- 2000 layers        2,000 marks over six layers: pan frames, one-mark changes
//
// Needs Playwright like the screenshots (see example/screenshots.mjs): set PLAYWRIGHT_MODULE.
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build, preview } from "vite"

const here = dirname(fileURLToPath(import.meta.url))
const config = resolve(here, "vite.config.ts")

async function loadPlaywright() {
  for (const name of ["playwright", "playwright-core"]) {
    try {
      return await import(name)
    } catch {}
  }
  const dir = process.env.PLAYWRIGHT_MODULE
  if (dir) return await import(pathToFileURL(join(dir, "index.mjs")).href)
  throw new Error("Playwright not found: install playwright, or set PLAYWRIGHT_MODULE to an installed copy")
}

const args = process.argv.slice(2)
const cases = args.length >= 2 ? [{ n: Number(args[0]), mode: args[1], cacheBelow: args[2] ? Number(args[2]) : undefined }] : [
  { n: 50_000, mode: "batch" },
  { n: 200_000, mode: "batch" },
  { n: 50_000, mode: "views" },
  { n: 2_000, mode: "layers" },
]

const { chromium } = await loadPlaywright()
await build({ configFile: config, logLevel: "warn" })
const server = await preview({ configFile: config, preview: { port: 5298, strictPort: false, open: false } })
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch({ args: ["--js-flags=--expose-gc"] })
const mb = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`
try {
  for (const { n, mode, cacheBelow } of cases) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
    page.on("pageerror", error => console.error(error.message))
    await page.goto(`${base}bench/`, { waitUntil: "networkidle" })
    const cdp = await page.context().newCDPSession(page)
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage")
      await cdp.send("HeapProfiler.collectGarbage")
      const usage = await cdp.send("Runtime.getHeapUsage")
      if (process.env.DEBUG) console.log(usage)
      // Typed arrays keep their bytes outside the JS heap, in backing stores: count both.
      return usage.usedSize + (usage.backingStorageSize ?? 0)
    }
    if (mode === "layers") {
      const buildMs = await page.evaluate(n => window.__bench.buildLayers(n), n)
      const { pan, change } = await page.evaluate(() => window.__bench.layerFrames())
      console.log(
        `${n.toLocaleString("en")} marks over 6 layers: build ${buildMs.toFixed(0)} ms; ` +
          `pan frame ${pan.median.toFixed(1)} ms (p95 ${pan.p95.toFixed(1)}); one mark changed ${change.median.toFixed(1)} ms (p95 ${change.p95.toFixed(1)})`,
      )
      await page.close()
      continue
    }
    const before = await heap()
    const buildMs = await page.evaluate(([n, mode, cacheBelow]) => window.__bench.build(n, mode, cacheBelow), [n, mode, cacheBelow])
    const after = await heap()
    const all = await page.evaluate(() => window.__bench.frames("all"))
    const zoomed = await page.evaluate(() => window.__bench.frames("in"))
    const hit = await page.evaluate(() => window.__bench.hits())
    const updates = await page.evaluate(() => window.__bench.updates())
    console.log(
      `${n.toLocaleString("en")} ${mode}: heap +${mb(after - before)} (${((after - before) / n).toFixed(0)} B/item), build ${buildMs.toFixed(0)} ms; ` +
        `frame all on screen ${all.median.toFixed(1)} ms (first ${all.first.toFixed(1)}) (p95 ${all.p95.toFixed(1)})${all.visible >= 0 ? ` drawing ${all.visible.toLocaleString("en")}` : ""}; ` +
        `zoomed in ${zoomed.median.toFixed(1)} ms (p95 ${zoomed.p95.toFixed(1)})${zoomed.visible >= 0 ? ` drawing ${zoomed.visible.toLocaleString("en")}` : ""}` +
        (hit >= 0 ? `; hit test ${hit.toFixed(2)} µs; update ${updates.perUpdateMicros.toFixed(2)} µs, next frame ${updates.frame.toFixed(1)} ms` : ""),
    )
    await page.close()
  }
} finally {
  await browser.close()
  await new Promise(done => server.httpServer.close(done))
}
