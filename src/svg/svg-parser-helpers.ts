import type {
  SvgClipPath,
  SvgDefs,
  SvgCircle,
  SvgEllipse,
  SvgGroup,
  SvgItem,
  SvgLine,
  SvgMask,
  SvgPath,
  SvgPolygon,
  SvgPolyline,
  SvgRect,
  SvgStyleAttrs,
  SvgText,
  SvgTransform,
  SvgTransformOp,
  SvgUse,
} from "./svg-types"

// ---------------------------------------------------------------------------
// Parsing entry
// ---------------------------------------------------------------------------

export function parseChildren(element: Element): SvgItem[] {
  const result: SvgItem[] = []
  for (let i = 0; i < element.children.length; i++) {
    const child = element.children.item(i)
    if (!child) {
      continue
    }
    const item = parseItem(child)
    if (item) {
      result.push(item)
    }
  }
  return result
}

export function parseItem(element: Element): SvgItem | null {
  const tag = element.tagName.toLowerCase()
  switch (tag) {
    case "path":
      return parsePath(element)
    case "mask":
      return parseMask(element)
    case "clippath":
      return parseClipPath(element)
    case "circle":
      return parseCircle(element)
    case "ellipse":
      return parseEllipse(element)
    case "rect":
      return parseRectEl(element)
    case "line":
      return parseLineEl(element)
    case "polyline":
      return parsePolyline(element)
    case "polygon":
      return parsePolygon(element)
    case "text":
      return parseTextEl(element)
    case "g":
      return parseGroup(element)
    case "defs":
      return parseDefs(element)
    case "use":
      return parseUse(element)
    default:
      return null
  }
}

// ---------------------------------------------------------------------------
// Numeric helpers
// ---------------------------------------------------------------------------

/** Parse a CSS length value, stripping any unit suffix (px, em, etc.) */
export function parseLength(s: string): number | null {
  if (!s) {
    return null
  }
  const n = parseFloat(s)
  return Number.isNaN(n) ? null : n
}

function getNum(el: Element, attr: string, fallback = 0): number {
  const v = el.getAttribute(attr)
  if (v === null) {
    return fallback
  }
  return parseLength(v) ?? fallback
}

function getOptNum(el: Element, attr: string): number | null {
  const v = el.getAttribute(attr)
  if (v === null) {
    return null
  }
  return parseLength(v)
}

// ---------------------------------------------------------------------------
// Style reader
// ---------------------------------------------------------------------------

export function readStyle(el: Element): SvgStyleAttrs {
  const attrs: SvgStyleAttrs = {}

  const fill = el.getAttribute("fill")
  if (fill !== null) {
    attrs.fill = fill
  }
  const fillRule = el.getAttribute("fill-rule") as "evenodd" | "nonzero" | null
  if (fillRule) {
    attrs.fillRule = fillRule
  }
  const fillOpacity = el.getAttribute("fill-opacity")
  if (fillOpacity !== null) {
    attrs.fillOpacity = parseFloat(fillOpacity)
  }
  const stroke = el.getAttribute("stroke")
  if (stroke !== null) {
    attrs.stroke = stroke
  }
  const strokeWidth = el.getAttribute("stroke-width")
  if (strokeWidth !== null) {
    attrs.strokeWidth = parseFloat(strokeWidth)
  }
  const strokeLinecap = el.getAttribute("stroke-linecap") as CanvasLineCap | null
  if (strokeLinecap) {
    attrs.strokeLinecap = strokeLinecap
  }
  const strokeLinejoin = el.getAttribute("stroke-linejoin") as CanvasLineJoin | null
  if (strokeLinejoin) {
    attrs.strokeLinejoin = strokeLinejoin
  }
  const strokeDasharray = el.getAttribute("stroke-dasharray")
  if (strokeDasharray && strokeDasharray !== "none") {
    attrs.strokeDasharray = strokeDasharray
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter(n => !Number.isNaN(n))
  }
  const strokeDashoffset = el.getAttribute("stroke-dashoffset")
  if (strokeDashoffset !== null) {
    attrs.strokeDashoffset = parseFloat(strokeDashoffset)
  }
  const strokeOpacity = el.getAttribute("stroke-opacity")
  if (strokeOpacity !== null) {
    attrs.strokeOpacity = parseFloat(strokeOpacity)
  }
  const clipRule = el.getAttribute("clip-rule") as "evenodd" | "nonzero" | null
  if (clipRule) {
    attrs.clipRule = clipRule
  }
  const opacity = el.getAttribute("opacity")
  if (opacity !== null) {
    attrs.opacity = parseFloat(opacity)
  }
  const mask = el.getAttribute("mask")
  if (mask) {
    attrs.mask = mask
  }
  const clipPath = el.getAttribute("clip-path")
  if (clipPath) {
    attrs.clipPath = clipPath
  }

  // Inline style= overrides individual presentation attributes (CSS cascade)
  const styleAttr = el.getAttribute("style")
  if (styleAttr) {
    Object.assign(attrs, parseInlineStyle(styleAttr))
  }

  return attrs
}

function parseInlineStyle(style: string): Partial<SvgStyleAttrs> {
  const result: Partial<SvgStyleAttrs> = {}
  for (const decl of style.split(";")) {
    const colonIdx = decl.indexOf(":")
    if (colonIdx < 0) {
      continue
    }
    const prop = decl.slice(0, colonIdx).trim()
    const val = decl.slice(colonIdx + 1).trim()
    switch (prop) {
      case "fill":
        result.fill = val
        break
      case "fill-rule":
        result.fillRule = val as "evenodd" | "nonzero"
        break
      case "fill-opacity":
        result.fillOpacity = parseFloat(val)
        break
      case "stroke":
        result.stroke = val
        break
      case "stroke-width":
        result.strokeWidth = parseFloat(val)
        break
      case "stroke-linecap":
        result.strokeLinecap = val as CanvasLineCap
        break
      case "stroke-linejoin":
        result.strokeLinejoin = val as CanvasLineJoin
        break
      case "stroke-dasharray":
        result.strokeDasharray =
          val === "none"
            ? []
            : val
                .trim()
                .split(/[\s,]+/)
                .map(Number)
        break
      case "stroke-dashoffset":
        result.strokeDashoffset = parseFloat(val)
        break
      case "stroke-opacity":
        result.strokeOpacity = parseFloat(val)
        break
      case "opacity":
        result.opacity = parseFloat(val)
        break
      case "clip-rule":
        result.clipRule = val as "evenodd" | "nonzero"
        break
    }
  }
  return result
}

// ---------------------------------------------------------------------------
// Transform parser
// ---------------------------------------------------------------------------

export function parseTransform(el: Element): SvgTransform | null {
  const attr = el.getAttribute("transform")
  if (!attr) {
    return null
  }
  const ops: SvgTransformOp[] = []
  const re = /(\w+)\(([^)]*)\)/g
  for (const match of attr.matchAll(re)) {
    const kind = match[1]
    const nums = match[2].trim().split(/[\s,]+/).map(Number)
    switch (kind) {
      case "translate":
        ops.push({ kind: "translate", tx: nums[0] ?? 0, ty: nums[1] ?? 0 })
        break
      case "scale":
        ops.push({ kind: "scale", sx: nums[0] ?? 1, sy: nums[1] ?? nums[0] ?? 1 })
        break
      case "rotate":
        ops.push({ kind: "rotate", angle: nums[0] ?? 0, cx: nums[1] ?? 0, cy: nums[2] ?? 0 })
        break
      case "skewX":
        ops.push({ kind: "skewX", angle: nums[0] ?? 0 })
        break
      case "skewY":
        ops.push({ kind: "skewY", angle: nums[0] ?? 0 })
        break
      case "matrix":
        ops.push({ kind: "matrix", a: nums[0], b: nums[1], c: nums[2], d: nums[3], e: nums[4], f: nums[5] })
        break
    }
  }
  return ops.length ? { ops } : null
}

// ---------------------------------------------------------------------------
// Per-tag parsers
// ---------------------------------------------------------------------------

function parsePath(el: Element): SvgPath | null {
  const d = el.getAttribute("d")
  if (!d) {
    return null
  }
  return { type: "path", d, ...readStyle(el) }
}

function parseMask(el: Element): SvgMask | null {
  const id = el.getAttribute("id")
  if (!id) {
    return null
  }
  return { type: "mask", id, children: parseChildren(el) }
}

function parseClipPath(el: Element): SvgClipPath | null {
  const id = el.getAttribute("id")
  if (!id) {
    return null
  }
  return { type: "clipPath", id, children: parseChildren(el) }
}

function parseCircle(el: Element): SvgCircle {
  return {
    type: "circle",
    cx: getNum(el, "cx"),
    cy: getNum(el, "cy"),
    r: getNum(el, "r"),
    ...readStyle(el),
  }
}

function parseEllipse(el: Element): SvgEllipse {
  return {
    type: "ellipse",
    cx: getNum(el, "cx"),
    cy: getNum(el, "cy"),
    rx: getNum(el, "rx"),
    ry: getNum(el, "ry"),
    ...readStyle(el),
  }
}

function parseRectEl(el: Element): SvgRect {
  return {
    type: "rect",
    x: getNum(el, "x"),
    y: getNum(el, "y"),
    width: getNum(el, "width"),
    height: getNum(el, "height"),
    rx: getOptNum(el, "rx"),
    ry: getOptNum(el, "ry"),
    ...readStyle(el),
  }
}

function parseLineEl(el: Element): SvgLine {
  return {
    type: "line",
    x1: getNum(el, "x1"),
    y1: getNum(el, "y1"),
    x2: getNum(el, "x2"),
    y2: getNum(el, "y2"),
    ...readStyle(el),
  }
}

function parsePolyline(el: Element): SvgPolyline | null {
  const points = el.getAttribute("points")
  if (!points) {
    return null
  }
  return { type: "polyline", points, ...readStyle(el) }
}

function parsePolygon(el: Element): SvgPolygon | null {
  const points = el.getAttribute("points")
  if (!points) {
    return null
  }
  return { type: "polygon", points, ...readStyle(el) }
}

function parseTextEl(el: Element): SvgText {
  const fontSizeRaw = el.getAttribute("font-size")
  const fontFamily = el.getAttribute("font-family")
  const fontWeight = el.getAttribute("font-weight")
  const fontStyle = el.getAttribute("font-style")
  const textAnchor = el.getAttribute("text-anchor") as "start" | "middle" | "end" | null
  const dominantBaseline = el.getAttribute("dominant-baseline")
  return {
    type: "text",
    x: getNum(el, "x"),
    y: getNum(el, "y"),
    content: el.textContent ?? "",
    fontSize: fontSizeRaw ? parseFloat(fontSizeRaw) : null,
    fontFamily,
    fontWeight,
    fontStyle,
    textAnchor,
    dominantBaseline,
    ...readStyle(el),
  }
}

function parseGroup(el: Element): SvgGroup {
  const opacityStr = el.getAttribute("opacity")
  const fill = el.getAttribute("fill")
  const stroke = el.getAttribute("stroke")
  const mask = el.getAttribute("mask")
  const clipPath = el.getAttribute("clip-path")
  return {
    type: "g",
    children: parseChildren(el),
    transform: parseTransform(el),
    opacity: opacityStr !== null ? parseFloat(opacityStr) : null,
    fill: fill ?? undefined,
    stroke: stroke ?? undefined,
    mask: mask ?? undefined,
    clipPath: clipPath ?? undefined,
  }
}

function parseDefs(el: Element): SvgDefs {
  return { type: "defs", children: parseChildren(el) }
}

function parseUse(el: Element): SvgUse | null {
  const href = el.getAttribute("href") ?? el.getAttribute("xlink:href")
  if (!href) {
    return null
  }
  return {
    type: "use",
    href,
    x: getOptNum(el, "x"),
    y: getOptNum(el, "y"),
    width: getOptNum(el, "width"),
    height: getOptNum(el, "height"),
  }
}

// ---------------------------------------------------------------------------
// XML
// ---------------------------------------------------------------------------

let xmlParser: DOMParser

export function parseXml(str: string): Element {
  if (!xmlParser) {
    xmlParser = new globalThis.DOMParser()
  }
  const doc = xmlParser.parseFromString(str, "image/svg+xml")
  const rootElement = doc.documentElement
  if (rootElement.tagName !== "svg") {
    throw new Error("Svg is not valid")
  }
  return rootElement
}

