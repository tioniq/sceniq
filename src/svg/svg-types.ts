// ---------------------------------------------------------------------------
// Base style attributes shared by most SVG shape elements
// ---------------------------------------------------------------------------
export interface SvgStyleAttrs {
  fill?: string | null
  fillRule?: "evenodd" | "nonzero" | null
  fillOpacity?: number | null
  stroke?: string | null
  strokeWidth?: number | null
  strokeLinecap?: CanvasLineCap | null
  strokeLinejoin?: CanvasLineJoin | null
  strokeDasharray?: number[] | null
  strokeDashoffset?: number | null
  strokeOpacity?: number | null
  clipRule?: "evenodd" | "nonzero" | null
  opacity?: number | null
  mask?: string | null
  clipPath?: string | null
}

// ---------------------------------------------------------------------------
// Concrete item types
// ---------------------------------------------------------------------------

export interface SvgPath extends SvgStyleAttrs {
  type: "path"
  d: string
}

export interface SvgMask {
  type: "mask"
  id: string
  children: SvgItem[]
}

export interface SvgClipPath {
  type: "clipPath"
  id: string
  children: SvgItem[]
}

export interface SvgCircle extends SvgStyleAttrs {
  type: "circle"
  cx: number
  cy: number
  r: number
}

export interface SvgEllipse extends SvgStyleAttrs {
  type: "ellipse"
  cx: number
  cy: number
  rx: number
  ry: number
}

export interface SvgRect extends SvgStyleAttrs {
  type: "rect"
  x: number
  y: number
  width: number
  height: number
  rx?: number | null
  ry?: number | null
}

export interface SvgLine extends SvgStyleAttrs {
  type: "line"
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface SvgPolyline extends SvgStyleAttrs {
  type: "polyline"
  points: string
}

export interface SvgPolygon extends SvgStyleAttrs {
  type: "polygon"
  points: string
}

export interface SvgText extends SvgStyleAttrs {
  type: "text"
  x: number
  y: number
  content: string
  fontSize?: number | null
  fontFamily?: string | null
  fontWeight?: string | null
  fontStyle?: string | null
  textAnchor?: "start" | "middle" | "end" | null
  dominantBaseline?: string | null
}

export interface SvgGroup {
  type: "g"
  children: SvgItem[]
  transform?: SvgTransform | null
  opacity?: number | null
  mask?: string | null
  clipPath?: string | null
  fill?: string | null
  stroke?: string | null
}

export interface SvgDefs {
  type: "defs"
  children: SvgItem[]
}

export interface SvgUse {
  type: "use"
  href: string
  x?: number | null
  y?: number | null
  width?: number | null
  height?: number | null
}

// ---------------------------------------------------------------------------
// Transform
// ---------------------------------------------------------------------------

export type SvgTransformOp =
  | { kind: "translate"; tx: number; ty: number }
  | { kind: "scale"; sx: number; sy: number }
  | { kind: "rotate"; angle: number; cx: number; cy: number }
  | { kind: "skewX"; angle: number }
  | { kind: "skewY"; angle: number }
  | { kind: "matrix"; a: number; b: number; c: number; d: number; e: number; f: number }

export interface SvgTransform {
  ops: SvgTransformOp[]
}

// ---------------------------------------------------------------------------
// Union
// ---------------------------------------------------------------------------

export type SvgItem =
  | SvgPath
  | SvgMask
  | SvgClipPath
  | SvgCircle
  | SvgEllipse
  | SvgRect
  | SvgLine
  | SvgPolyline
  | SvgPolygon
  | SvgText
  | SvgGroup
  | SvgDefs
  | SvgUse

