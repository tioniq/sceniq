/** An immutable RGBA colour, channels 0 to 255. `toString` gives `#rrggbbaa`. */
export class Color {
  public readonly r: number
  public readonly g: number
  public readonly b: number
  public readonly a: number

  constructor(r: number, g: number, b: number, a: number = 255) {
    this.r = r
    this.g = g
    this.b = b
    this.a = a
  }

  grayscale(): Color {
    const gray = Math.round(0.299 * this.r + 0.587 * this.g + 0.114 * this.b)
    return new Color(gray, gray, gray, this.a)
  }

  toString(): string {
    return this.toHexString()
  }

  toRgbString(): string {
    return `rgb(${this.r}, ${this.g}, ${this.b})`
  }

  /** `rgba(r, g, b, a)` with alpha from 0 to 1, as a canvas and CSS take it. */
  toRgbaString(): string {
    return `rgba(${this.r}, ${this.g}, ${this.b}, ${Math.round((this.a / 255) * 1000) / 1000})`
  }

  toHexString(): string {
    return `#${this.r.toString(16).padStart(2, "0")}${this.g.toString(16).padStart(2, "0")}${this.b.toString(16).padStart(2, "0")}${this.a.toString(16).padStart(2, "0")}`
  }

  toHexWithoutAlphaString(): string {
    return `#${this.r.toString(16).padStart(2, "0")}${this.g.toString(16).padStart(2, "0")}${this.b.toString(16).padStart(2, "0")}`
  }

  lighter(percent: number): Color {
    const r = Math.min(255, this.r + Math.round(2.55 * percent))
    const g = Math.min(255, this.g + Math.round(2.55 * percent))
    const b = Math.min(255, this.b + Math.round(2.55 * percent))
    return new Color(r, g, b, this.a)
  }

  darker(percent: number): Color {
    const r = Math.max(0, this.r - Math.round(2.55 * percent))
    const g = Math.max(0, this.g - Math.round(2.55 * percent))
    const b = Math.max(0, this.b - Math.round(2.55 * percent))
    return new Color(r, g, b, this.a)
  }

  withRed(red: number): Color {
    return new Color(red, this.g, this.b, this.a)
  }

  withGreen(green: number): Color {
    return new Color(this.r, green, this.b, this.a)
  }

  withBlue(blue: number): Color {
    return new Color(this.r, this.g, blue, this.a)
  }

  withAlpha(alpha: number): Color {
    return new Color(this.r, this.g, this.b, alpha)
  }

  withOpacity(opacity: number): Color {
    return new Color(this.r, this.g, this.b, Math.round(this.a * opacity))
  }

  // Should blend the color with background color to make it fully opaque
  blendWithBackground(background: Color): Color {
    const alpha = this.a / 255
    const r = Math.round(this.r * alpha + background.r * (1 - alpha))
    const g = Math.round(this.g * alpha + background.g * (1 - alpha))
    const b = Math.round(this.b * alpha + background.b * (1 - alpha))
    return new Color(r, g, b, 255)
  }

  equals(color: Color): boolean {
    return this.r === color.r && this.g === color.g && this.b === color.b && this.a === color.a
  }

  static parse(color: string): Color {
    const str = color.replace("#", "")
    if (str.length === 3) {
      return new Color(parseInt(str[0] + str[0], 16), parseInt(str[1] + str[1], 16), parseInt(str[2] + str[2], 16), 255)
    }
    if (str.length === 4) {
      return new Color(
        parseInt(str[0] + str[0], 16),
        parseInt(str[1] + str[1], 16),
        parseInt(str[2] + str[2], 16),
        parseInt(str[3] + str[3], 16)
      )
    }
    if (str.length === 6) {
      return new Color(parseInt(str.slice(0, 2), 16), parseInt(str.slice(2, 4), 16), parseInt(str.slice(4, 6), 16), 255)
    }
    if (str.length === 8) {
      return new Color(
        parseInt(str.slice(0, 2), 16),
        parseInt(str.slice(2, 4), 16),
        parseInt(str.slice(4, 6), 16),
        parseInt(str.slice(6, 8), 16)
      )
    }
    throw new Error("Invalid color format")
  }

  static readonly black: Color = /* @__PURE__ */ new Color(0, 0, 0, 255)

  static readonly white: Color = /* @__PURE__ */ new Color(255, 255, 255, 255)

  static readonly red: Color = /* @__PURE__ */ new Color(255, 0, 0, 255)

  static readonly green: Color = /* @__PURE__ */ new Color(0, 255, 0, 255)

  static readonly blue: Color = /* @__PURE__ */ new Color(0, 0, 255, 255)

  static readonly transparent: Color = /* @__PURE__ */ new Color(0, 0, 0, 0)

  static fromRgb(r: number, g: number, b: number, a: number = 255): Color {
    return new Color(r, g, b, a)
  }

  static fromHsl(h: number, s: number, l: number, a: number = 255): Color {
    const c = (1 - Math.abs(2 * l - 1)) * s
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
    const m = l - c / 2
    let r = 0
    let g = 0
    let b = 0
    if (h < 60) {
      r = c
      g = x
    } else if (h < 120) {
      r = x
      g = c
    } else if (h < 180) {
      g = c
      b = x
    } else if (h < 240) {
      g = x
      b = c
    } else if (h < 300) {
      r = x
      b = c
    } else {
      r = c
      b = x
    }
    return new Color(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255), a)
  }

  static interpolate(from: Color, to: Color, progress: number): Color {
    const r = from.r + Math.round((to.r - from.r) * progress)
    const g = from.g + Math.round((to.g - from.g) * progress)
    const b = from.b + Math.round((to.b - from.b) * progress)
    const a = from.a + Math.round((to.a - from.a) * progress)
    return new Color(r, g, b, a)
  }
}
