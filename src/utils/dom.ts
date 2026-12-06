/** A new `<canvas>` of the current document. Called when a surface or layer is made, never at import. */
export function createCanvasElement(): HTMLCanvasElement {
  const document = globalThis.document
  if (!document) {
    throw new Error("sceniq needs a DOM document to create canvases")
  }
  return document.createElement("canvas")
}

let measureContext: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined

/**
 * A shared 2D context used only to measure text, made on first use: an `OffscreenCanvas` where there
 * is one, otherwise a detached `<canvas>`. Null where neither exists.
 */
export function getMeasureContext(): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  if (measureContext !== undefined) {
    return measureContext
  }
  if (typeof globalThis.OffscreenCanvas === "function") {
    measureContext = new OffscreenCanvas(1, 1).getContext("2d")
  }
  if (!measureContext && globalThis.document) {
    measureContext = globalThis.document.createElement("canvas").getContext("2d")
  }
  measureContext ??= null
  return measureContext
}
