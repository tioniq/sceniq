import type { Var } from "@tioniq/eventiq"

const ratios = /* @__PURE__ */ new WeakMap<object, Var<number>>()

/**
 * @internal Records that what is drawn into `canvas` (a surface's or a layer's bitmap) is at `dpr`
 * device pixels per CSS pixel: the scene's ratio, times an export's scale while one draws.
 */
export function setCanvasPixelRatio(canvas: object, dpr: Var<number>): void {
  ratios.set(canvas, dpr)
}

/**
 * Device pixels per CSS pixel of what is drawn into `canvas`: its surface's ratio, or the window's
 * for a canvas no surface owns.
 */
export function canvasPixelRatio(canvas: object): number {
  const ratio = ratios.get(canvas)
  return ratio ? ratio.value : globalThis.devicePixelRatio || 1
}
