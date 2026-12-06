import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, it } from "vitest"
// @ts-expect-error: a plain .mjs script without types
import { bundle } from "../scripts/size.mjs"

/**
 * Checks the built package the way users get it: every entry imports in plain Node (server-side rendering,
 * tests, tooling) without a DOM, and importing one small export leaves the SVG parser and React out.
 * Run `npm run build` first; `npm run test:smoke` does both.
 */
const dist = resolve(__dirname, "../dist")
const built = existsSync(resolve(dist, "index.js"))
if (!built && process.env.npm_lifecycle_event === "test:smoke") {
  throw new Error("dist/index.js is missing: run npm run build first")
}

const entries = ["index", "svg/index", "react/index"]

describe.skipIf(!built)("the built package in plain Node (no DOM)", () => {
  it("marks the React entry as client-only for React Server Components hosts", async () => {
    const { readFile } = await import("node:fs/promises")
    for (const file of ["react/index.js", "react/index.cjs"]) {
      expect((await readFile(resolve(dist, file), "utf8")).startsWith('"use client"')).toBe(true)
    }
  })

  it("has no document or window here", () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe("undefined")
    expect(typeof (globalThis as { window?: unknown }).window).toBe("undefined")
  })

  it.each(entries)("imports %s as ESM", async entry => {
    const module = await import(/* @vite-ignore */ pathToFileURL(resolve(dist, `${entry}.js`)).href)
    expect(Object.keys(module).length).toBeGreaterThan(0)
  })

  it.each(entries)("requires %s as CommonJS", entry => {
    const require = createRequire(__filename)
    const module = require(resolve(dist, `${entry}.cjs`))
    expect(Object.keys(module).length).toBeGreaterThan(0)
  })

  it("creates DOM-free objects without a document", async () => {
    const lib = await import(/* @vite-ignore */ pathToFileURL(resolve(dist, "index.js")).href)
    expect(new lib.Point(1, 2).x).toBe(1)
    expect(lib.Color.parse("#ff0000").r).toBe(255)
    expect(new lib.FrameScheduler({ requestFrame: () => 0 })).toBeTruthy()
    const batch = new lib.ShapeBatch({ items: [{ x: 0, y: 0, width: 10, height: 10 }] })
    expect(batch.indexAt(new lib.Point(5, 5))).toBe(0)
  })
})

describe.skipIf(!built)("tree shaking", () => {
  const svgMarkers = ["Svg is not valid", "http://www.w3.org/2000/svg"]

  it("leaves the SVG parser and React out of `import { Point }`", async () => {
    const code: string = await bundle('export { Point } from "@tioniq/sceniq"')
    for (const marker of svgMarkers) expect(code).not.toContain(marker)
    expect(code).not.toMatch(/from\s*"react"/)
    expect(code.length).toBeLessThan(4000)
  })

  it("leaves the SVG parser and React out of `import { Scene }`", async () => {
    const code: string = await bundle('export { Scene } from "@tioniq/sceniq"')
    for (const marker of svgMarkers) expect(code).not.toContain(marker)
    expect(code).not.toMatch(/from\s*"react"/)
  })

  it("includes them when they are imported (the markers are real)", async () => {
    const svg: string = await bundle('export { parseSvg } from "@tioniq/sceniq/svg"')
    expect(svgMarkers.some(marker => svg.includes(marker))).toBe(true)
    const react: string = await bundle('export { SceneCanvas } from "@tioniq/sceniq/react"')
    expect(react).toMatch(/from\s*"react"/)
  })
})
