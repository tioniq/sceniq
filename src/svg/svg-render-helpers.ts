import { Color } from "../color/color"
import type { SvgItem, SvgStyleAttrs, SvgTransform } from "./svg-types"
import { cachedPath } from "./path-cache"

/**
 * Resolve the effective fill color for an element.
 * Priority: customFill (reactive override) → item's own fill → global SVG fill
 */
export function resolveFill(
  itemFill: string | null | undefined,
  customFill: string | Color | null,
  globalFill: string | null
): string | null {
  if (customFill) {
    return customFill instanceof Color ? customFill.toHexString() : customFill
  }
  if (itemFill !== undefined) {
    return itemFill
  }
  return globalFill
}

/** Apply an SVG transform attribute to the canvas context */
export function applyTransform(ctx: CanvasRenderingContext2D, transform: SvgTransform | null | undefined): void {
  if (!transform) {
    return
  }
  for (const op of transform.ops) {
    switch (op.kind) {
      case "translate":
        ctx.translate(op.tx, op.ty)
        break
      case "scale":
        ctx.scale(op.sx, op.sy)
        break
      case "rotate": {
        if (op.cx !== 0 || op.cy !== 0) {
          ctx.translate(op.cx, op.cy)
          ctx.rotate((op.angle * Math.PI) / 180)
          ctx.translate(-op.cx, -op.cy)
        } else {
          ctx.rotate((op.angle * Math.PI) / 180)
        }
        break
      }
      case "skewX":
        ctx.transform(1, 0, Math.tan((op.angle * Math.PI) / 180), 1, 0, 0)
        break
      case "skewY":
        ctx.transform(1, Math.tan((op.angle * Math.PI) / 180), 0, 1, 0, 0)
        break
      case "matrix":
        ctx.transform(op.a, op.b, op.c, op.d, op.e, op.f)
        break
    }
  }
}

/** Set stroke-dasharray / stroke-dashoffset on the context */
export function setDash(ctx: CanvasRenderingContext2D, style: SvgStyleAttrs): void {
  if (style.strokeDasharray && style.strokeDasharray.length > 0) {
    ctx.setLineDash(style.strokeDasharray)
    ctx.lineDashOffset = style.strokeDashoffset ?? 0
  } else {
    ctx.setLineDash([])
    ctx.lineDashOffset = 0
  }
}

/**
 * Execute fn with globalAlpha multiplied by opacity.
 * If opacity is 1 (or absent) the closure is called directly without allocation.
 */
export function withOpacity(ctx: CanvasRenderingContext2D, opacity: number | null | undefined, fn: () => void): void {
  if (opacity !== null && opacity !== undefined && opacity !== 1) {
    const prev = ctx.globalAlpha
    ctx.globalAlpha = prev * opacity
    fn()
    ctx.globalAlpha = prev
  } else {
    fn()
  }
}

/** Apply clip regions from a list of clipPath / mask children */
export function applyClipItems(ctx: CanvasRenderingContext2D, items: SvgItem[]): void {
  for (const child of items) {
    if (child.type === "path") {
      ctx.clip(cachedPath(child, child.d, d => new Path2D(d)), child.clipRule ?? undefined)
    } else if (child.type === "rect") {
      const p = new Path2D()
      const rx = child.rx ?? child.ry ?? 0
      const ry = child.ry ?? child.rx ?? 0
      if (rx > 0 || ry > 0) {
        p.roundRect(child.x, child.y, child.width, child.height, [rx, ry])
      } else {
        p.rect(child.x, child.y, child.width, child.height)
      }
      ctx.clip(p)
    }
  }
}

