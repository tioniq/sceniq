import { readFile, writeFile } from "node:fs/promises"
import { defineConfig } from "tsup"

/** The React entry runs in the browser: Next.js and other React Server Components hosts need the directive. */
async function markReactEntryClientOnly(): Promise<void> {
  for (const file of ["dist/react/index.js", "dist/react/index.cjs"]) {
    const code = await readFile(file, "utf8")
    if (!code.startsWith('"use client"')) {
      await writeFile(file, `"use client";\n${code}`)
    }
  }
}

export default defineConfig(() => ({
  entry: {
    index: "src/index.ts",
    "svg/index": "src/svg/index.ts",
    "react/index": "src/react/index.ts",
  },
  format: ["cjs", "esm"],
  dts: true,
  splitting: true,
  sourcemap: false,
  clean: true,
  minify: false,
  external: ["@tioniq/eventiq", "@tioniq/disposiq", "react"],
  onSuccess: markReactEntryClientOnly,
}))
