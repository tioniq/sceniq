import { type IVary, strictEqualityComparer, type VarOrVal } from "@tioniq/eventiq"
import { LiveObject } from "../../live-object"

export type FontStyle = "" | "normal" | "italic" | FontStyleOblique
export type FontStyleOblique = "oblique" | `oblique ${number}${"deg" | "grad" | "rad" | "turn"}`
export type FontWeight =
  | ""
  | FontWeightThin
  | FontWeightExtraLight
  | FontWeightLight
  | FontWeightNormal
  | FontWeightMedium
  | FontWeightSemiBold
  | FontWeightBold
  | FontWeightExtraBold
  | FontWeightBlack
  | "bolder"
  | "lighter"
export type FontWeightThin = 100
export type FontWeightExtraLight = 200
export type FontWeightLight = 300
export type FontWeightNormal = "normal" | 400
export type FontWeightMedium = 500
export type FontWeightSemiBold = 600
export type FontWeightBold = "bold" | 700
export type FontWeightExtraBold = 800
export type FontWeightBlack = 900

export type FontSizeAbsolute =
  | "xx-small"
  | "x-small"
  | "small"
  | "medium"
  | "large"
  | "x-large"
  | "xx-large"
  | "xxx-large"
export type FontSizeRelative = "smaller" | "larger"
export type FontSizeLength =
  | `${number}px`
  | `${number}em`
  | `${number}ex`
  | `${number}ch`
  | `${number}rem`
  | `${number}vw`
  | `${number}vh`
  | `${number}vmin`
  | `${number}vmax`
export type FontSizePercent = `${number}%`
export type FontSizeNumber = number
export type FontSize = FontSizeAbsolute | FontSizeRelative | FontSizeLength | FontSizePercent | FontSizeNumber

export type FontLineHeightNormal = "normal"
/** Unitless values: use this number multiplied by the element's font size */
export type FontLineHeightUnitless = number
export type FontLineHeightLength =
  | `${number}em`
  | `${number}ex`
  | `${number}ch`
  | `${number}rem`
  | `${number}vw`
  | `${number}vh`
  | `${number}vmin`
  | `${number}vmax`
export type FontLineHeightPercent = `${number}%`
export type FontLineHeight =
  | FontLineHeightNormal
  | FontLineHeightUnitless
  | FontLineHeightLength
  | FontLineHeightPercent

export type FontFamilyGeneric =
  | "serif"
  | "sans-serif"
  | "monospace"
  | "cursive"
  | "fantasy"
  | "system-ui"
  | "ui-serif"
  | "ui-sans-serif"
  | "ui-monospace"
  | "ui-rounded"
  | "emoji"
  | "math"
  | "fangsong"
export type FontFamilyValue = FontFamilyGeneric | string
export type FontFamily = FontFamilyValue | FontFamilyValue[]

export interface TextFont {
  family?: FontFamily
  size?: FontSize
  style?: FontStyle
  weight?: FontWeight
  lineHeight?: number
  stretch?: CanvasFontStretch
  variantCaps?: CanvasFontVariantCaps
  kerning?: CanvasFontKerning
}

export interface TextFontOptions {
  family?: VarOrVal<FontFamily | undefined | null>
  size?: VarOrVal<FontSize | undefined | null>
  style?: VarOrVal<FontStyle | undefined | null>
  weight?: VarOrVal<FontWeight | undefined | null>
  lineHeight?: VarOrVal<number | undefined | null>
  stretch?: VarOrVal<CanvasFontStretch | undefined | null>
  variantCaps?: VarOrVal<CanvasFontVariantCaps | undefined | null>
  kerning?: VarOrVal<CanvasFontKerning | undefined | null>
}

export class TextFontImpl extends LiveObject implements TextFont {
  private readonly _family: IVary<FontFamily | undefined | null>
  private readonly _size: IVary<FontSize | undefined | null>
  private readonly _style: IVary<FontStyle | undefined | null>
  private readonly _weight: IVary<FontWeight | undefined | null>
  private readonly _lineHeight: IVary<number | undefined | null>
  private readonly _stretch: IVary<CanvasFontStretch | undefined | null>
  private readonly _variantCaps: IVary<CanvasFontVariantCaps | undefined | null>
  private readonly _kerning: IVary<CanvasFontKerning | undefined | null>
  private _dirty = true
  private _font: string | undefined

  constructor(options?: TextFontOptions) {
    super()
    this._family = this.createVary(options?.family, strictEqualityComparer)
    this._size = this.createVary(options?.size, strictEqualityComparer)
    this._style = this.createVary(options?.style, strictEqualityComparer)
    this._weight = this.createVary(options?.weight, strictEqualityComparer)
    this._lineHeight = this.createVary(options?.lineHeight, strictEqualityComparer)
    this._stretch = this.createVary(options?.stretch, strictEqualityComparer)
    this._variantCaps = this.createVary(options?.variantCaps, strictEqualityComparer)
    this._kerning = this.createVary(options?.kerning, strictEqualityComparer)
  }

  protected override invalidate(): void {
    this._dirty = true
    super.invalidate()
  }

  get family(): FontFamily | undefined {
    return this._family.value ?? undefined
  }

  set family(value: FontFamily) {
    this._family.value = value
  }

  get size(): FontSize | undefined {
    return this._size.value ?? undefined
  }

  set size(value: FontSize) {
    this._size.value = value
  }

  get style(): FontStyle | undefined {
    return this._style.value ?? undefined
  }

  set style(value: FontStyle) {
    this._style.value = value
  }

  get weight(): FontWeight | undefined {
    return this._weight.value ?? undefined
  }

  set weight(value: FontWeight) {
    this._weight.value = value
  }

  get lineHeight(): number | undefined {
    return this._lineHeight.value ?? undefined
  }

  set lineHeight(value: number) {
    this._lineHeight.value = value
  }

  get stretch(): CanvasFontStretch | undefined {
    return this._stretch.value ?? undefined
  }

  set stretch(value: CanvasFontStretch) {
    this._stretch.value = value
  }

  get variantCaps(): CanvasFontVariantCaps | undefined {
    return this._variantCaps.value ?? undefined
  }

  set variantCaps(value: CanvasFontVariantCaps) {
    this._variantCaps.value = value
  }

  get kerning(): CanvasFontKerning | undefined {
    return this._kerning.value ?? undefined
  }

  set kerning(value: CanvasFontKerning) {
    this._kerning.value = value
  }

  set(options: TextFont): void {
    if (!options) {
      return
    }
    this._family.value = options.family
    this._size.value = options.size
    this._style.value = options.style
    this._weight.value = options.weight
    this._lineHeight.value = options.lineHeight
    this._stretch.value = options.stretch
    this._variantCaps.value = options.variantCaps
    this._kerning.value = options.kerning
    this.invalidate()
  }

  get value(): string {
    let font = this._font
    if (this._dirty || font === undefined) {
      font = this._buildFont()
      this._font = font
      this._dirty = false
    }
    return font
  }

  // https://developer.mozilla.org/en-US/docs/Web/CSS/font-family#formal_syntax
  private _buildFont(): string {
    let result = ""
    const style = this._style.value
    if (style) {
      result += `${style} `
    }
    const variantCaps = this._variantCaps.value
    if (variantCaps) {
      result += `${variantCaps} `
    }
    const weight = this._weight.value
    if (weight) {
      result += `${weight} `
    }
    const size = this._size.value
    if (size != undefined) {
      result += `${typeof size === "number" ? `${size}px` : size} `
    } else {
      // It is required to have a font-size
      result += "16px "
    }
    const family = this._family.value
    if (family) {
      if (typeof family === "string") {
        if (family.indexOf(" ") !== -1 && family.indexOf(",") === -1) {
          result += `"${family}"`
        } else {
          result += family
        }
      } else {
        result += family.map(family => (family.indexOf(" ") !== -1 ? `"${family}"` : family)).join(", ")
      }
      result += " "
    } else {
      // It is required to have a font-family
      result += "sans-serif "
    }
    if (result.endsWith(" ")) {
      result = result.slice(0, -1)
    }
    return result
  }
}
