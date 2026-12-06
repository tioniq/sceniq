import { isVariableOf, type IVary, type Var, type VarOrVal } from "@tioniq/eventiq"
import { Color } from "../../color/color"
import { Size } from "../../geo/size"
import { RectBounds } from "../../graphics/rect-bounds"
import { layoutEpoch } from "../../layout-epoch"
import type { ViewBox } from "../../layouts/view-box"
import { getMeasureContext } from "../../utils/dom"
import { type DrawState, type HitTestContext, View, type ViewOptions } from "../../view"
import { type TextFont, TextFontImpl, type TextFontOptions } from "./font"
import { type TextLine, wrapText } from "./text-wrap"

/** `start` and `end` follow `direction`: `start` is the left in left-to-right text and the right in right-to-left. */
export type TextAlignment = "left" | "center" | "right" | "start" | "end"

export type TextDirection = "ltr" | "rtl" | "inherit"

export interface TextViewOptions extends ViewOptions {
  readonly text: VarOrVal<string>
  readonly font?: TextFontOptions
  /** The fill colour. Default black. */
  readonly color?: VarOrVal<string | Color | null>
  readonly align?: VarOrVal<TextAlignment>
  /**
   * The base direction for bidirectional text: `"rtl"` for Hebrew or Arabic paragraphs. `"inherit"`
   * takes the canvas element's CSS direction. Default `"inherit"`.
   */
  readonly direction?: VarOrVal<TextDirection>
  /** Lines past this many are dropped and the last one ends in the ellipsis. */
  readonly maxLines?: VarOrVal<number | null>
  /**
   * What marks text cut off by `maxLines` or too wide for its line: a string, `true` for "…"
   * (default), or `false` to cut nothing and let it overflow. Text is never squashed to fit.
   */
  readonly ellipsis?: VarOrVal<string | boolean>
  /** Breaks a word wider than the line between its characters. Default true. */
  readonly breakLongWords?: boolean
  /** The locale for finding word boundaries. Default: the runtime's. */
  readonly locale?: string
}

/** What a layout was made from: compared field by field, so no key string is built per frame. */
interface TextLayoutInputs {
  readonly epoch: number
  readonly font: string
  readonly stretch: CanvasFontStretch | null | undefined
  readonly variantCaps: CanvasFontVariantCaps | null | undefined
  readonly kerning: CanvasFontKerning | null | undefined
  readonly direction: TextDirection
  readonly maxLines: number | null
  readonly ellipsis: string | null
  readonly maxWidth: number
  readonly text: string
}

interface TextLayout extends TextLayoutInputs {
  readonly lines: TextLine[]
  readonly maxRenderLineWidth: number
  readonly ascent: number
  readonly fontHeight: number
}

type MeasureContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/**
 * Text that wraps to the width it is given. Lines break between words (found with
 * `Intl.Segmenter`, so scripts without spaces wrap too), long words break between characters, and
 * text that does not fit ends in an ellipsis. Layouts are cached per text, font and width.
 */
export class TextView extends View {
  private readonly _text: IVary<string>
  private readonly _font: TextFontImpl
  private readonly _color: IVary<string | null>
  private readonly _align: IVary<TextAlignment>
  private readonly _direction: IVary<TextDirection>
  private readonly _maxLines: IVary<number | null>
  private readonly _ellipsis: IVary<string | boolean>
  private readonly _breakLongWords: boolean
  private readonly _locale: string | undefined
  /** The last two layouts: one for the width the view is measured at, one for the width it is drawn at. */
  private _layouts: [TextLayout | null, TextLayout | null] = [null, null]

  constructor(options: TextViewOptions) {
    super(options)
    this._text = this.createVary(options.text)
    this._color = this.createVary(
      isVariableOf<string | Color | null>(options?.color)
        ? options.color.map(v => (v instanceof Color ? v.toHexString() : v))
        : options?.color instanceof Color
          ? options.color.toHexString()
          : (options?.color ?? null),
    )
    this._align = this.createVary(options.align ?? "left")
    this._direction = this.createVary(options.direction ?? "inherit")
    this._maxLines = this.createVary(options.maxLines ?? null)
    this._ellipsis = this.createVary(options.ellipsis ?? true)
    this._breakLongWords = options.breakLongWords ?? true
    this._locale = options.locale
    this._font = new TextFontImpl(options?.font)
    this.registerEvent(this._font.onChanged)
  }

  get font(): TextFont {
    return this._font
  }

  set font(value: TextFont) {
    this._font.set(value)
  }

  get color(): Var<string | null> {
    return this._color
  }

  set color(value: string | Color | null | undefined) {
    this._color.value = value instanceof Color ? value.toHexString() : (value ?? null)
  }

  get text(): Var<string> {
    return this._text
  }

  set text(value: string) {
    this._text.value = value
  }

  get align(): IVary<TextAlignment> {
    return this._align
  }

  set align(value: TextAlignment) {
    this._align.value = value
  }

  get direction(): IVary<TextDirection> {
    return this._direction
  }

  set direction(value: TextDirection) {
    this._direction.value = value
  }

  get maxLines(): IVary<number | null> {
    return this._maxLines
  }

  set maxLines(value: number | null) {
    this._maxLines.value = value
  }

  /** The lines the text is laid out in at `maxWidth`, measured as when drawn. */
  measureLines(maxWidth: number = Infinity): ReadonlyArray<TextLine> {
    const context = getMeasureContext()
    return context ? this._layout(context, maxWidth).lines : []
  }

  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    const maxWidth = measuredBox.getRealWidth(Infinity)
    const context = getMeasureContext()
    if (!context) {
      return RectBounds.zero
    }
    const layout = this._layout(context, maxWidth)
    const lineHeight = this._font.lineHeight ?? layout.fontHeight
    // A fixed width is the view's width, so `align` places the lines within it. Otherwise the view
    // is as wide as its widest line, at most the box's width, and a layout aligns it.
    const width = typeof measuredBox.width === "number" ? measuredBox.width : Math.min(layout.maxRenderLineWidth, maxWidth)
    return RectBounds.fromSize(new Size(width, layout.lines.length * lineHeight))
  }

  /**
   * The text split into lines at `maxWidth`, measured once per text, font and width rather than on
   * every frame.
   */
  private _layout(context: MeasureContext, maxWidth: number): TextLayout {
    const font = this._font
    const text = this._text.value
    const direction = this._direction.value
    const maxLines = this._maxLines.value
    const ellipsisOption = this._ellipsis.value
    const ellipsis = ellipsisOption === true ? "\u2026" : ellipsisOption === false ? null : ellipsisOption
    const inputs: TextLayoutInputs = {
      epoch: layoutEpoch(),
      font: font.value,
      stretch: font.stretch,
      variantCaps: font.variantCaps,
      kerning: font.kerning,
      direction,
      maxLines,
      ellipsis,
      maxWidth,
      text,
    }
    const [first, second] = this._layouts
    if (first && sameInputs(first, inputs)) {
      return first
    }
    if (second && sameInputs(second, inputs)) {
      this._layouts = [second, first]
      return second
    }
    applyFontStyle(context, font)
    applyDirection(context, direction)
    const spaceMetrics = context.measureText(" ")
    const wrapped = wrapText(text, maxWidth, s => context.measureText(s).width, {
      breakLongWords: this._breakLongWords,
      maxLines,
      ellipsis,
      locale: this._locale,
    })
    const layout: TextLayout = {
      ...inputs,
      lines: wrapped.lines,
      maxRenderLineWidth: wrapped.width,
      ascent: spaceMetrics.fontBoundingBoxAscent,
      fontHeight: spaceMetrics.fontBoundingBoxAscent + spaceMetrics.fontBoundingBoxDescent,
    }
    this._layouts = [layout, first]
    return layout
  }

  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState): void {
    const measureContext = getMeasureContext()
    if (!measureContext) {
      return
    }
    const direction = this._direction.value
    // Always set: a view without a colour must not draw in whatever the previous view left.
    context.fillStyle = this._color.value || "#000000"
    const boxWidth = state.localBounds.width
    const layout = this._layout(measureContext, boxWidth)
    applyFontStyle(context, this._font)
    const previousDirection = context.direction
    const previousAlign = context.textAlign
    applyDirection(context, direction)
    context.textAlign = "left"
    const align = resolveAlign(this._align.value, context.direction)
    const lines = layout.lines
    const ascent = layout.ascent
    const fontHeight = layout.fontHeight
    const lineHeight = this._font.lineHeight ?? fontHeight
    const width = boxWidth === Infinity ? layout.maxRenderLineWidth : boxWidth
    const startYOffset = (lineHeight - fontHeight) / 2
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      // Widths come from the layout, so aligning costs no measuring per frame.
      const x = align === "left" ? 0 : align === "center" ? (width - line.width) / 2 : width - line.width
      context.fillText(line.text, x, startYOffset + ascent + i * lineHeight)
    }
    context.direction = previousDirection
    context.textAlign = previousAlign
  }

  protected hitTest(_context: HitTestContext): boolean {
    return false
  }
}

function resolveAlign(align: TextAlignment, direction: CanvasDirection): "left" | "center" | "right" {
  if (align === "start") {
    return direction === "rtl" ? "right" : "left"
  }
  if (align === "end") {
    return direction === "rtl" ? "left" : "right"
  }
  return align
}

function applyDirection(context: MeasureContext, direction: TextDirection) {
  if (context.direction !== direction) {
    context.direction = direction
  }
}

/** Sets every font property, unset ones to their defaults, so no view inherits another's. */
function applyFontStyle(context: MeasureContext, style: TextFontImpl) {
  context.font = style.value
  const stretch = style.stretch ?? "normal"
  if (context.fontStretch !== stretch) {
    context.fontStretch = stretch
  }
  const variantCaps = style.variantCaps ?? "normal"
  if (context.fontVariantCaps !== variantCaps) {
    context.fontVariantCaps = variantCaps
  }
  const kerning = style.kerning ?? "auto"
  if (context.fontKerning !== kerning) {
    context.fontKerning = kerning
  }
}

function sameInputs(a: TextLayoutInputs, b: TextLayoutInputs): boolean {
  return (
    a.epoch === b.epoch &&
    a.maxWidth === b.maxWidth &&
    a.maxLines === b.maxLines &&
    a.direction === b.direction &&
    a.ellipsis === b.ellipsis &&
    a.stretch === b.stretch &&
    a.variantCaps === b.variantCaps &&
    a.kerning === b.kerning &&
    a.font === b.font &&
    a.text === b.text
  )
}
