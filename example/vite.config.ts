import { resolve } from "node:path"
import { defineConfig } from "vite"

const root = import.meta.dirname
const src = resolve(root, "../src")

// The demos import the package by its public entry points only. Here those names point at the
// sources, so the demos run without a build of the package; an app using the published package
// imports exactly the same names.
export default defineConfig({
  root,
  base: "./",
  publicDir: resolve(root, "../docs/screenshots"),
  resolve: {
    alias: [
      { find: /^@tioniq\/sceniq$/, replacement: resolve(src, "index.ts") },
      { find: /^@tioniq\/sceniq\/react$/, replacement: resolve(src, "react/index.ts") },
      { find: /^@tioniq\/sceniq\/svg$/, replacement: resolve(src, "svg/index.ts") },
    ],
  },
  server: { port: 5296, strictPort: false },
  preview: { port: 5297, strictPort: false },
  build: {
    outDir: resolve(root, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(root, "index.html"),
        graph: resolve(root, "graph/index.html"),
        map: resolve(root, "map/index.html"),
        chart: resolve(root, "chart/index.html"),
        text: resolve(root, "text/index.html"),
        animation: resolve(root, "animation/index.html"),
        bench: resolve(root, "bench/index.html"),
      },
    },
  },
})
