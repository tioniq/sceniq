import type { SvgItem, SvgStyleAttrs, SvgTransform } from "./svg-types"

// ---------------------------------------------------------------------------
// XML escaping
// ---------------------------------------------------------------------------

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

// ---------------------------------------------------------------------------
// Style → SVG attribute string
// ---------------------------------------------------------------------------

export function styleAttrsToSvg(s: SvgStyleAttrs): string {
  const parts: string[] = []
  if (s.fill !== undefined && s.fill !== null) {
    parts.push(`fill="${escapeXml(s.fill)}"`)
  }
  if (s.fillRule) {
    parts.push(`fill-rule="${s.fillRule}"`)
  }
  if (s.fillOpacity !== undefined && s.fillOpacity !== null) {
    parts.push(`fill-opacity="${s.fillOpacity}"`)
  }
  if (s.stroke) {
    parts.push(`stroke="${escapeXml(s.stroke)}"`)
  }
  if (s.strokeWidth !== undefined && s.strokeWidth !== null) {
    parts.push(`stroke-width="${s.strokeWidth}"`)
  }
  if (s.strokeLinecap) {
    parts.push(`stroke-linecap="${s.strokeLinecap}"`)
  }
  if (s.strokeLinejoin) {
    parts.push(`stroke-linejoin="${s.strokeLinejoin}"`)
  }
  if (s.strokeDasharray && s.strokeDasharray.length > 0) {
    parts.push(`stroke-dasharray="${s.strokeDasharray.join(" ")}"`)
  }
  if (s.strokeDashoffset !== undefined && s.strokeDashoffset !== null) {
    parts.push(`stroke-dashoffset="${s.strokeDashoffset}"`)
  }
  if (s.strokeOpacity !== undefined && s.strokeOpacity !== null) {
    parts.push(`stroke-opacity="${s.strokeOpacity}"`)
  }
  if (s.clipRule) {
    parts.push(`clip-rule="${s.clipRule}"`)
  }
  if (s.opacity !== undefined && s.opacity !== null) {
    parts.push(`opacity="${s.opacity}"`)
  }
  if (s.mask) {
    parts.push(`mask="${escapeXml(s.mask)}"`)
  }
  if (s.clipPath) {
    parts.push(`clip-path="${escapeXml(s.clipPath)}"`)
  }
  return parts.length ? ` ${parts.join(" ")}` : ""
}

// ---------------------------------------------------------------------------
// Transform → SVG attribute string
// ---------------------------------------------------------------------------

export function transformToSvg(t: SvgTransform | null | undefined): string {
  if (!t || t.ops.length === 0) {
    return ""
  }
  const parts = t.ops.map(op => {
    switch (op.kind) {
      case "translate":
        return `translate(${op.tx},${op.ty})`
      case "scale":
        return `scale(${op.sx},${op.sy})`
      case "rotate":
        return op.cx || op.cy ? `rotate(${op.angle},${op.cx},${op.cy})` : `rotate(${op.angle})`
      case "skewX":
        return `skewX(${op.angle})`
      case "skewY":
        return `skewY(${op.angle})`
      case "matrix":
        return `matrix(${op.a},${op.b},${op.c},${op.d},${op.e},${op.f})`
      default:
        return ""
    }
  })
  return ` transform="${parts.join(" ")}"`
}

// ---------------------------------------------------------------------------
// Item → SVG string
// ---------------------------------------------------------------------------

export function itemToRawSvg(item: SvgItem): string {
  switch (item.type) {
    case "path":
      return `<path d="${escapeXml(item.d)}"${styleAttrsToSvg(item)}/>`

    case "circle":
      return `<circle cx="${item.cx}" cy="${item.cy}" r="${item.r}"${styleAttrsToSvg(item)}/>`

    case "ellipse":
      return `<ellipse cx="${item.cx}" cy="${item.cy}" rx="${item.rx}" ry="${item.ry}"${styleAttrsToSvg(item)}/>`

    case "rect": {
      const rxStr = item.rx !== null && item.rx !== undefined ? ` rx="${item.rx}"` : ""
      const ryStr = item.ry !== null && item.ry !== undefined ? ` ry="${item.ry}"` : ""
      return `<rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}"${rxStr}${ryStr}${styleAttrsToSvg(item)}/>`
    }

    case "line":
      return `<line x1="${item.x1}" y1="${item.y1}" x2="${item.x2}" y2="${item.y2}"${styleAttrsToSvg(item)}/>`

    case "polyline":
      return `<polyline points="${escapeXml(item.points)}"${styleAttrsToSvg(item)}/>`

    case "polygon":
      return `<polygon points="${escapeXml(item.points)}"${styleAttrsToSvg(item)}/>`

    case "text": {
      const fontParts: string[] = []
      if (item.fontSize !== null && item.fontSize !== undefined) {
        fontParts.push(`font-size="${item.fontSize}"`)
      }
      if (item.fontFamily) {
        fontParts.push(`font-family="${escapeXml(item.fontFamily)}"`)
      }
      if (item.fontWeight) {
        fontParts.push(`font-weight="${item.fontWeight}"`)
      }
      if (item.fontStyle) {
        fontParts.push(`font-style="${item.fontStyle}"`)
      }
      if (item.textAnchor) {
        fontParts.push(`text-anchor="${item.textAnchor}"`)
      }
      if (item.dominantBaseline) {
        fontParts.push(`dominant-baseline="${item.dominantBaseline}"`)
      }
      const fontStr = fontParts.length ? ` ${fontParts.join(" ")}` : ""
      return `<text x="${item.x}" y="${item.y}"${fontStr}${styleAttrsToSvg(item)}>${escapeXml(item.content)}</text>`
    }

    case "g": {
      const opacityStr = item.opacity !== null && item.opacity !== undefined ? ` opacity="${item.opacity}"` : ""
      const fillStr = item.fill !== undefined && item.fill !== null ? ` fill="${escapeXml(item.fill)}"` : ""
      const strokeStr = item.stroke !== undefined && item.stroke !== null ? ` stroke="${escapeXml(item.stroke)}"` : ""
      const maskStr = item.mask ? ` mask="${escapeXml(item.mask)}"` : ""
      const clipStr = item.clipPath ? ` clip-path="${escapeXml(item.clipPath)}"` : ""
      const inner = item.children.map(itemToRawSvg).join("")
      return `<g${transformToSvg(item.transform)}${opacityStr}${fillStr}${strokeStr}${maskStr}${clipStr}>${inner}</g>`
    }

    case "defs":
      return `<defs>${item.children.map(itemToRawSvg).join("")}</defs>`

    case "mask":
      return `<mask id="${escapeXml(item.id)}">${item.children.map(itemToRawSvg).join("")}</mask>`

    case "clipPath":
      return `<clipPath id="${escapeXml(item.id)}">${item.children.map(itemToRawSvg).join("")}</clipPath>`

    case "use": {
      const x = item.x !== null && item.x !== undefined ? ` x="${item.x}"` : ""
      const y = item.y !== null && item.y !== undefined ? ` y="${item.y}"` : ""
      const w = item.width !== null && item.width !== undefined ? ` width="${item.width}"` : ""
      const h = item.height !== null && item.height !== undefined ? ` height="${item.height}"` : ""
      return `<use href="${escapeXml(item.href)}"${x}${y}${w}${h}/>`
    }
  }
}
