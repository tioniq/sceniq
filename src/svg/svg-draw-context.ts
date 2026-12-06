import type { Color } from "../color/color"
import type { SvgClipPath, SvgItem, SvgMask } from "./svg-types"

/**
 * Immutable draw context passed through the render tree.
 * Built once per Svg instance (not per frame) and reused.
 */
export interface DrawContext {
  readonly masks: ReadonlyMap<string, SvgMask>
  readonly clipPaths: ReadonlyMap<string, SvgClipPath>
  readonly defs: ReadonlyMap<string, SvgItem>
  readonly globalFill: string | null
  readonly customFill: string | Color | null
  readonly defaultLineWidth: number
  readonly defaultLineCap: CanvasLineCap
  readonly defaultLineJoin: CanvasLineJoin
}

/** Create a DrawContext with updated customFill (cheap, no Map re-build) */
export function withCustomFill(dc: DrawContext, customFill: string | Color | null): DrawContext {
  if (dc.customFill === customFill) {
    return dc
  }
  return { ...dc, customFill }
}

/** Create a DrawContext with updated globalFill (cheap, no Map re-build) */
export function withGlobalFill(dc: DrawContext, globalFill: string | null | undefined): DrawContext {
  if (globalFill === undefined || dc.globalFill === globalFill) {
    return dc
  }
  return { ...dc, globalFill }
}

// ---------------------------------------------------------------------------
// Build – called once at parse time, not per frame
// ---------------------------------------------------------------------------

function collectDefs(items: SvgItem[], dc: MutableDrawContext): void {
  for (const item of items) {
    if (item.type === "mask") {
      dc.masks.set(item.id, item)
    } else if (item.type === "clipPath") {
      dc.clipPaths.set(item.id, item)
    } else if (item.type === "defs") {
      for (const child of item.children) {
        const asAny = child as unknown as Record<string, unknown>
        if ("id" in child && asAny["id"]) {
          dc.defs.set(asAny["id"] as string, child)
        }
        collectDefs([child], dc)
      }
    } else if (item.type === "g") {
      collectDefs(item.children, dc)
    }
  }
}

interface MutableDrawContext {
  masks: Map<string, SvgMask>
  clipPaths: Map<string, SvgClipPath>
  defs: Map<string, SvgItem>
  globalFill: string | null
  customFill: string | Color | null
  defaultLineWidth: number
  defaultLineCap: CanvasLineCap
  defaultLineJoin: CanvasLineJoin
}

/**
 * Build a DrawContext from an item list.
 * This should be called once per Svg instance, not per frame.
 */
export function buildDrawContext(
  items: SvgItem[],
  globalFill: string | null,
  defaultLineWidth: number,
  defaultLineCap: CanvasLineCap,
  defaultLineJoin: CanvasLineJoin
): DrawContext {
  const dc: MutableDrawContext = {
    masks: new Map(),
    clipPaths: new Map(),
    defs: new Map(),
    globalFill,
    customFill: null,
    defaultLineWidth,
    defaultLineCap,
    defaultLineJoin,
  }
  collectDefs(items, dc)
  return dc
}


