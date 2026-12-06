/** Measures the advance width of a string in the current font. */
export type MeasureText = (text: string) => number

export interface TextLine {
  /** The line's text, without the spaces it was broken at. */
  readonly text: string
  /** Its width as measured when wrapping. */
  readonly width: number
}

export interface WrapTextOptions {
  /** Breaks a word wider than the line between its characters instead of letting it overflow. Default true. */
  readonly breakLongWords?: boolean
  /** Lines past this many are dropped, and the last kept line ends in `ellipsis`. */
  readonly maxLines?: number | null
  /**
   * Appended where text is cut: after the last of `maxLines`, and to a line that still does not fit
   * (a single character wider than the line, or any long word with `breakLongWords` off). Null cuts
   * nothing and lets such lines overflow. Default `"…"`.
   */
  readonly ellipsis?: string | null
  /** The locale word boundaries are found for. Default: the runtime's. */
  readonly locale?: string
  /** Use `Intl.Segmenter` where available (default). False forces the whitespace fallback. */
  readonly useSegmenter?: boolean
}

export interface WrappedText {
  readonly lines: TextLine[]
  /** The widest line. */
  readonly width: number
  /** Whether anything was cut off or ellipsized. */
  readonly truncated: boolean
}

const EPSILON = 1e-6

/**
 * Splits `text` into lines no wider than `maxWidth`. Lines break at `\n` and between words: word
 * boundaries come from `Intl.Segmenter`, so text without spaces (Chinese, Japanese, Thai) wraps too;
 * without it, at whitespace and between CJK characters. A word wider than a line is broken between
 * graphemes, and text cut off by `maxLines` ends in an ellipsis.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  measure: MeasureText,
  options?: WrapTextOptions,
): WrappedText {
  const breakLongWords = options?.breakLongWords ?? true
  const maxLines = options?.maxLines != null && options.maxLines > 0 ? Math.floor(options.maxLines) : Infinity
  const ellipsis = options?.ellipsis === undefined ? "…" : options.ellipsis
  const segmenter = options?.useSegmenter === false ? null : getWordSegmenter(options?.locale)
  const cache = new Map<string, number>()
  const width = (s: string): number => {
    if (s.length === 0) {
      return 0
    }
    let w = cache.get(s)
    if (w === undefined) {
      w = measure(s)
      cache.set(s, w)
    }
    return w
  }

  const lines: TextLine[] = []
  let truncated = false
  if (text.length === 0) {
    return { lines, width: 0, truncated }
  }
  const paragraphs = text.split("\n")
  if (paragraphs.length > 1 && paragraphs[paragraphs.length - 1] === "") {
    paragraphs.pop()
  }

  outer: for (let p = 0; p < paragraphs.length; p++) {
    const units = breakUnits(paragraphs[p], segmenter)
    if (units.length === 0) {
      lines.push({ text: "", width: 0 })
      if (lines.length >= maxLines && p < paragraphs.length - 1) {
        truncated = true
        break
      }
      continue
    }
    let line = ""
    /** Width of `line` including its trailing spaces. */
    let lineAdvance = 0
    /** Width of `line` without its trailing spaces. */
    let lineVisible = 0
    const pushLine = (): boolean => {
      lines.push({ text: line.trimEnd(), width: lineVisible })
      line = ""
      lineAdvance = 0
      lineVisible = 0
      return lines.length < maxLines
    }
    for (let u = 0; u < units.length; u++) {
      const unit = units[u]
      const visible = unit.trimEnd()
      const unitVisible = width(visible)
      const unitAdvance = visible.length === unit.length ? unitVisible : width(unit)
      if (line.length === 0 || lineAdvance + unitVisible <= maxWidth + EPSILON) {
        if (line.length > 0 || unitVisible <= maxWidth + EPSILON || !breakLongWords) {
          lineVisible = visible.length > 0 ? lineAdvance + unitVisible : lineVisible
          lineAdvance += unitAdvance
          line += unit
          continue
        }
      } else if (!pushLine()) {
        truncated = true
        line = units.slice(u).join("")
        break outer
      }
      // `unit` starts a line.
      if (unitVisible <= maxWidth + EPSILON || !breakLongWords) {
        line = unit
        lineAdvance = unitAdvance
        lineVisible = unitVisible
        continue
      }
      // A word wider than the line: as many graphemes per line as fit.
      const graphemes = splitGraphemes(visible)
      let piece = ""
      for (const grapheme of graphemes) {
        const candidate = piece + grapheme
        if (piece.length > 0 && width(candidate) > maxWidth + EPSILON) {
          line = piece
          lineVisible = width(piece)
          if (!pushLine()) {
            truncated = true
            line = graphemes.slice(graphemes.indexOf(grapheme)).join("") + units.slice(u + 1).join("")
            break outer
          }
          piece = grapheme
        } else {
          piece = candidate
        }
      }
      line = piece + unit.slice(visible.length)
      lineVisible = width(piece)
      lineAdvance = lineVisible + (unit.length > visible.length ? width(unit.slice(visible.length)) : 0)
    }
    if (line.length > 0 || lines.length === 0 || units.length > 0) {
      if (!pushLine() && p < paragraphs.length - 1) {
        truncated = true
        break
      }
    }
  }

  if (truncated && lines.length > 0 && ellipsis != null) {
    // The last kept line runs on into what was cut: it ends in the ellipsis.
    const last = lines[lines.length - 1]
    const text = truncateText(`${last.text}${ellipsis}`, maxWidth, width, ellipsis, true)
    lines[lines.length - 1] = { text, width: width(text) }
  }
  if (ellipsis != null) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].width > maxWidth + EPSILON) {
        const text = truncateText(lines[i].text, maxWidth, width, ellipsis, false)
        lines[i] = { text, width: width(text) }
        truncated = true
      }
    }
  }
  let widest = 0
  for (const line of lines) {
    widest = Math.max(widest, line.width)
  }
  return { lines, width: widest, truncated }
}

/**
 * `text` cut to fit `maxWidth` with `ellipsis` at its end. With `endsInEllipsis`, `text` already ends
 * in the ellipsis, which is kept.
 */
export function truncateText(
  text: string,
  maxWidth: number,
  measure: MeasureText,
  ellipsis: string,
  endsInEllipsis = false,
): string {
  if (measure(text) <= maxWidth + EPSILON) {
    return text
  }
  const body = endsInEllipsis ? text.slice(0, text.length - ellipsis.length) : text
  const graphemes = splitGraphemes(body)
  let low = 0
  let high = graphemes.length
  // The largest count of graphemes that fits with the ellipsis after it.
  while (low < high) {
    const mid = (low + high + 1) >>> 1
    const candidate = graphemes.slice(0, mid).join("").trimEnd() + ellipsis
    if (measure(candidate) <= maxWidth + EPSILON) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  if (low === 0) {
    return measure(ellipsis) <= maxWidth + EPSILON ? ellipsis : ""
  }
  return graphemes.slice(0, low).join("").trimEnd() + ellipsis
}

interface WordSegment {
  readonly segment: string
  readonly isWordLike?: boolean
}

interface WordSegmenter {
  segment(text: string): Iterable<WordSegment>
}

const segmenters = /* @__PURE__ */ new Map<string, WordSegmenter | null>()

function getWordSegmenter(locale?: string): WordSegmenter | null {
  const key = locale ?? ""
  let segmenter = segmenters.get(key)
  if (segmenter === undefined) {
    const Segmenter = (Intl as { Segmenter?: new (locale?: string, options?: object) => WordSegmenter }).Segmenter
    segmenter = Segmenter ? new Segmenter(locale, { granularity: "word" }) : null
    segmenters.set(key, segmenter)
  }
  return segmenter
}

let graphemeSegmenter: WordSegmenter | null | undefined

/** The user-perceived characters of `text`, so an emoji or an accented letter is never split. */
export function splitGraphemes(text: string): string[] {
  if (graphemeSegmenter === undefined) {
    const Segmenter = (Intl as { Segmenter?: new (locale?: string, options?: object) => WordSegmenter }).Segmenter
    graphemeSegmenter = Segmenter ? new Segmenter(undefined, { granularity: "grapheme" }) : null
  }
  if (!graphemeSegmenter) {
    return Array.from(text)
  }
  const result: string[] = []
  for (const s of graphemeSegmenter.segment(text)) {
    result.push(s.segment)
  }
  return result
}

const WHITESPACE = /^\s+$/
const TRAILING_WHITESPACE = /\s$/
/** Characters between which a line may break with no space: CJK ideographs, kana, Hangul. */
const CJK = /[⺀-⿿぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/
/** Characters after which a line may break: hyphens and dashes. */
const BREAK_AFTER = /[-‐–—/]$/

/**
 * The pieces of a paragraph between which a line may break, each a word with its trailing spaces
 * (leading spaces form their own piece); joined, they are the paragraph.
 */
export function breakUnits(paragraph: string, segmenter: WordSegmenter | null): string[] {
  if (paragraph.length === 0) {
    return []
  }
  const units: string[] = []
  let current = ""
  let previousWordLike = false
  const segments: WordSegment[] = segmenter ? Array.from(segmenter.segment(paragraph)) : fallbackSegments(paragraph)
  for (const { segment, isWordLike } of segments) {
    const isSpace = WHITESPACE.test(segment)
    const canBreak =
      current.length > 0 &&
      !isSpace &&
      (TRAILING_WHITESPACE.test(current) ||
        (previousWordLike && !!isWordLike && (CJK.test(segment[0]) || CJK.test(current[current.length - 1]) || !!segmenter)) ||
        (BREAK_AFTER.test(current) && !!isWordLike))
    if (canBreak) {
      units.push(current)
      current = ""
    }
    current += segment
    if (!isSpace) {
      previousWordLike = !!isWordLike
    }
  }
  if (current.length > 0) {
    units.push(current)
  }
  return units
}

/** Words, spaces, CJK characters and other runs, for runtimes without `Intl.Segmenter`. */
function fallbackSegments(paragraph: string): WordSegment[] {
  const result: WordSegment[] = []
  const pattern = /\s+|[⺀-⿿぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]|[^\s⺀-⿿぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]+/gu
  for (const match of paragraph.matchAll(pattern)) {
    const segment = match[0]
    result.push({ segment, isWordLike: !WHITESPACE.test(segment) })
  }
  return result
}
