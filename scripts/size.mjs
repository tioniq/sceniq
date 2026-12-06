// Bundles a few typical imports of the built package with esbuild (minified, peers external) and reports
// their minified and gzip sizes. Fails when a bundle grows past its budget.
//
//   npm run size            (builds first)
//   node scripts/size.mjs   (uses the existing dist)
import { existsSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { build } from "esbuild"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const dist = resolve(root, "dist")
if (!existsSync(resolve(dist, "index.js"))) {
  console.error("dist/index.js is missing: run npm run build first")
  process.exit(1)
}

/** Each case: what a user writes, and the gzip budget in kB. */
export const cases = [
  { name: 'import { Scene } from "@tioniq/sceniq"', code: 'export { Scene } from "@tioniq/sceniq"', budget: 17 },
  {
    name: "Scene + views + zoom-pan (a typical app)",
    code: 'export { Scene, attachZoomPan, RoundedRectangleView, TextView, PathView, Point, Size } from "@tioniq/sceniq"',
    budget: 26,
  },
  {
    name: "Scene + range zoom, chase, theme colours (a time chart)",
    code: 'export { Scene, attachRangeZoom, chase, createCssColorVar, TextView, PathView } from "@tioniq/sceniq"',
    budget: 27,
  },
  { name: "Scene + ShapeBatch", code: 'export { Scene, ShapeBatch } from "@tioniq/sceniq"', budget: 24 },
  { name: "placeLabels alone", code: 'export { placeLabels } from "@tioniq/sceniq"', budget: 3 },
  { name: 'import * from "@tioniq/sceniq"', code: 'export * from "@tioniq/sceniq"', budget: 52 },
  { name: 'import * from "@tioniq/sceniq/svg"', code: 'export * from "@tioniq/sceniq/svg"', budget: 12 },
  { name: 'import * from "@tioniq/sceniq/react"', code: 'export * from "@tioniq/sceniq/react"', budget: 17 },
]

/** Bundles `code` against dist, with the peer dependencies left out; returns the minified output. */
export async function bundle(code) {
  const result = await build({
    stdin: { contents: code, resolveDir: root, loader: "js" },
    bundle: true,
    minify: true,
    format: "esm",
    write: false,
    platform: "browser",
    external: ["@tioniq/eventiq", "@tioniq/disposiq", "react", "react/*"],
    alias: {
      "@tioniq/sceniq/svg": resolve(dist, "svg/index.js"),
      "@tioniq/sceniq/react": resolve(dist, "react/index.js"),
      "@tioniq/sceniq": resolve(dist, "index.js"),
    },
    logLevel: "silent",
  })
  return result.outputFiles[0].text
}

const kb = n => `${(n / 1024).toFixed(1)} kB`

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let failed = false
  const rows = []
  for (const c of cases) {
    const text = await bundle(c.code)
    const min = Buffer.byteLength(text)
    const gz = gzipSync(text, { level: 9 }).length
    const over = gz > c.budget * 1024
    failed ||= over
    rows.push([c.name, kb(min), kb(gz), `${c.budget} kB${over ? "  OVER" : ""}`])
  }
  const widths = [0, 1, 2, 3].map(i => Math.max(...rows.map(r => r[i].length), ["case", "min", "gzip", "budget"][i].length))
  const line = r => r.map((v, i) => (i === 0 ? v.padEnd(widths[i]) : v.padStart(widths[i]))).join("  ")
  console.log(line(["case", "min", "gzip", "budget"]))
  for (const r of rows) console.log(line(r))
  console.log("(esbuild, minified, @tioniq/eventiq, @tioniq/disposiq and react external)")
  if (failed) {
    console.error("A bundle is over its budget.")
    process.exit(1)
  }
}
