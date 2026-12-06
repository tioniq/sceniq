import type {
  SvgCircle,
  SvgEllipse,
  SvgGroup,
  SvgItem,
  SvgLine,
  SvgPath,
  SvgPolygon,
  SvgPolyline,
  SvgRect,
  SvgStyleAttrs,
  SvgText,
  SvgUse,
} from "./svg-types"
import { applyClipItems, applyTransform, resolveFill, setDash, withOpacity } from "./svg-render-helpers"
import { type DrawContext, withGlobalFill } from "./svg-draw-context"
import { cachedPath } from "./path-cache"

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

export function drawItems(ctx: CanvasRenderingContext2D, items: SvgItem[], dc: DrawContext): void {
  for (const item of items) {
    drawItem(ctx, item, dc)
  }
}

export function drawItem(ctx: CanvasRenderingContext2D, item: SvgItem, dc: DrawContext): void {
  switch (item.type) {
    case "path":
      drawPath(ctx, item, dc)
      break
    case "circle":
      drawCircle(ctx, item, dc)
      break
    case "ellipse":
      drawEllipse(ctx, item, dc)
      break
    case "rect":
      drawRect(ctx, item, dc)
      break
    case "line":
      drawLine(ctx, item, dc)
      break
    case "polyline":
      drawPolyShape(ctx, item, dc, false)
      break
    case "polygon":
      drawPolyShape(ctx, item, dc, true)
      break
    case "text":
      drawText(ctx, item, dc)
      break
    case "g":
      drawGroup(ctx, item, dc)
      break
    case "use":
      drawUse(ctx, item, dc)
      break
    case "defs":
    case "mask":
    case "clipPath":
      // collected into DrawContext at parse time – nothing to draw inline
      break
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Push a save/clip if the element references a clipPath or mask.
 * Returns whether a save was pushed (caller must restore if true).
 */
function pushClip(ctx: CanvasRenderingContext2D, style: SvgStyleAttrs, dc: DrawContext): boolean {
  const clipId = style.clipPath ? getRefId(style.clipPath) : null
  const maskId = style.mask ? getRefId(style.mask) : null

  if (!clipId && !maskId) {
    return false
  }

  ctx.save()

  if (clipId) {
    const clipDef = dc.clipPaths.get(clipId)
    if (clipDef) {
      applyClipItems(ctx, clipDef.children)
    }
  }

  if (maskId) {
    const maskDef = dc.masks.get(maskId)
    if (maskDef) {
      applyClipItems(ctx, maskDef.children)
    }
  }

  return true
}

function strokeAndFillShape(
  ctx: CanvasRenderingContext2D,
  path2d: Path2D,
  style: SvgStyleAttrs,
  dc: DrawContext
): void {
  const fillColor = resolveFill(style.fill, dc.customFill, dc.globalFill)
  const hasFill = fillColor !== null && fillColor !== "none"
  const hasStroke = !!style.stroke && style.stroke !== "none"

  withOpacity(ctx, style.opacity, () => {
    if (hasFill) {
      const prevAlpha = ctx.globalAlpha
      if (style.fillOpacity !== null && style.fillOpacity !== undefined) {
        ctx.globalAlpha = prevAlpha * style.fillOpacity
      }
      ctx.fillStyle = fillColor!
      ctx.fill(path2d, style.fillRule ?? undefined)
      ctx.globalAlpha = prevAlpha
    }

    if (hasStroke) {
      const prevAlpha = ctx.globalAlpha
      if (style.strokeOpacity !== null && style.strokeOpacity !== undefined) {
        ctx.globalAlpha = prevAlpha * style.strokeOpacity
      }
      ctx.lineJoin = style.strokeLinejoin ?? dc.defaultLineJoin
      ctx.lineCap = style.strokeLinecap ?? dc.defaultLineCap
      ctx.lineWidth = style.strokeWidth ?? dc.defaultLineWidth
      ctx.strokeStyle = style.stroke!
      setDash(ctx, style)
      ctx.stroke(path2d)
      ctx.globalAlpha = prevAlpha
    }
  })
}

// ---------------------------------------------------------------------------
// Per-element draw functions
// ---------------------------------------------------------------------------

function drawPath(ctx: CanvasRenderingContext2D, item: SvgPath, dc: DrawContext): void {
  const path2d = cachedPath(item, item.d, parsePath)
  const clipped = pushClip(ctx, item, dc)
  strokeAndFillShape(ctx, path2d, item, dc)
  if (clipped) {
    ctx.restore()
  }
}

function drawCircle(ctx: CanvasRenderingContext2D, item: SvgCircle, dc: DrawContext): void {
  const p = new Path2D()
  p.arc(item.cx, item.cy, item.r, 0, Math.PI * 2)
  const clipped = pushClip(ctx, item, dc)
  strokeAndFillShape(ctx, p, item, dc)
  if (clipped) {
    ctx.restore()
  }
}

function drawEllipse(ctx: CanvasRenderingContext2D, item: SvgEllipse, dc: DrawContext): void {
  const p = new Path2D()
  p.ellipse(item.cx, item.cy, item.rx, item.ry, 0, 0, Math.PI * 2)
  const clipped = pushClip(ctx, item, dc)
  strokeAndFillShape(ctx, p, item, dc)
  if (clipped) {
    ctx.restore()
  }
}

function drawRect(ctx: CanvasRenderingContext2D, item: SvgRect, dc: DrawContext): void {
  const p = new Path2D()
  const rx = item.rx ?? item.ry ?? 0
  const ry = item.ry ?? item.rx ?? 0
  if (rx > 0 || ry > 0) {
    p.roundRect(item.x, item.y, item.width, item.height, [rx, ry])
  } else {
    p.rect(item.x, item.y, item.width, item.height)
  }
  const clipped = pushClip(ctx, item, dc)
  strokeAndFillShape(ctx, p, item, dc)
  if (clipped) {
    ctx.restore()
  }
}

function drawLine(ctx: CanvasRenderingContext2D, item: SvgLine, dc: DrawContext): void {
  const stroke = item.stroke && item.stroke !== "none" ? item.stroke : null
  const effectiveStroke = stroke ?? dc.globalFill
  if (!effectiveStroke || effectiveStroke === "none") {
    return
  }
  const p = new Path2D()
  p.moveTo(item.x1, item.y1)
  p.lineTo(item.x2, item.y2)
  withOpacity(ctx, item.opacity, () => {
    ctx.lineJoin = item.strokeLinejoin ?? dc.defaultLineJoin
    ctx.lineCap = item.strokeLinecap ?? dc.defaultLineCap
    ctx.lineWidth = item.strokeWidth ?? dc.defaultLineWidth
    ctx.strokeStyle = effectiveStroke
    setDash(ctx, item)
    ctx.stroke(p)
  })
}

function parsePath(d: string): Path2D {
  return new Path2D(d)
}

function buildPolygonPath(points: string): Path2D {
  return buildPolyPath(points, true)
}

function buildPolylinePath(points: string): Path2D {
  return buildPolyPath(points, false)
}

function buildPolyPath(points: string, close: boolean): Path2D {
  const p = new Path2D()
  const coords = points.trim().split(/[\s,]+/).map(Number)
  for (let i = 0; i + 1 < coords.length; i += 2) {
    if (i === 0) {
      p.moveTo(coords[0], coords[1])
    } else {
      p.lineTo(coords[i], coords[i + 1])
    }
  }
  if (close) {
    p.closePath()
  }
  return p
}

function drawPolyShape(
  ctx: CanvasRenderingContext2D,
  item: SvgPolyline | SvgPolygon,
  dc: DrawContext,
  close: boolean
): void {
  const p = cachedPath(item, item.points, close ? buildPolygonPath : buildPolylinePath)
  const clipped = pushClip(ctx, item, dc)
  strokeAndFillShape(ctx, p, item, dc)
  if (clipped) {
    ctx.restore()
  }
}

function drawText(ctx: CanvasRenderingContext2D, item: SvgText, dc: DrawContext): void {
  const size = item.fontSize ?? 16
  const family = item.fontFamily ?? "sans-serif"
  const weight = item.fontWeight ?? "normal"
  const style = item.fontStyle ?? "normal"
  ctx.font = `${style} ${weight} ${size}px ${family}`
  ctx.textAlign = (item.textAnchor as CanvasTextAlign) ?? "start"
  ctx.textBaseline = (item.dominantBaseline as CanvasTextBaseline) ?? "alphabetic"

  const fillColor = resolveFill(item.fill, dc.customFill, dc.globalFill)
  withOpacity(ctx, item.opacity, () => {
    if (fillColor && fillColor !== "none") {
      const prevAlpha = ctx.globalAlpha
      if (item.fillOpacity !== null && item.fillOpacity !== undefined) {
        ctx.globalAlpha = prevAlpha * item.fillOpacity
      }
      ctx.fillStyle = fillColor
      ctx.fillText(item.content, item.x, item.y)
      ctx.globalAlpha = prevAlpha
    }
    if (item.stroke && item.stroke !== "none") {
      ctx.strokeStyle = item.stroke
      ctx.lineWidth = item.strokeWidth ?? dc.defaultLineWidth
      ctx.strokeText(item.content, item.x, item.y)
    }
  })
}

function drawGroup(ctx: CanvasRenderingContext2D, item: SvgGroup, dc: DrawContext): void {
  ctx.save()
  applyTransform(ctx, item.transform)

  // Inherit group-level fill/stroke into a child context (cheap spread, no Map re-build)
  const childDc = withGlobalFill(dc, item.fill)

  const clipId = item.clipPath ? getRefId(item.clipPath) : null
  if (clipId) {
    const clipDef = dc.clipPaths.get(clipId)
    if (clipDef) {
      applyClipItems(ctx, clipDef.children)
    }
  }

  const maskId = item.mask ? getRefId(item.mask) : null
  if (maskId) {
    const maskDef = dc.masks.get(maskId)
    if (maskDef) {
      applyClipItems(ctx, maskDef.children)
    }
  }

  withOpacity(ctx, item.opacity, () => drawItems(ctx, item.children, childDc))
  ctx.restore()
}

function drawUse(ctx: CanvasRenderingContext2D, item: SvgUse, dc: DrawContext): void {
  const refId = item.href.startsWith("#") ? item.href.slice(1) : item.href
  const ref = dc.defs.get(refId)
  if (!ref) {
    return
  }
  ctx.save()
  ctx.translate(item.x ?? 0, item.y ?? 0)
  drawItem(ctx, ref, dc)
  ctx.restore()
}

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function getRefId(ref: string): string {
  if (ref.startsWith("url(#")) {
    return ref.slice(5, -1)
  }
  if (ref.startsWith("#")) {
    return ref.slice(1)
  }
  return ref
}

