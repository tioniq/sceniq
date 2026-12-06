import { describe, expect, it } from "vitest"
import { breakUnits, splitGraphemes, truncateText, wrapText } from "../src/drawables/text/text-wrap"

/** Every character 10 wide, spaces 5, CJK 20: widths are easy to add up by hand. */
const measure = (text: string) => {
  let width = 0
  for (const ch of text) {
    width += ch === " " ? 5 : /[぀-ヿ一-鿿]/.test(ch) ? 20 : 10
  }
  return width
}

const texts = (result: { lines: { text: string }[] }) => result.lines.map(line => line.text)

describe("wrapText", () => {
  it("keeps a line that fits whole", () => {
    const result = wrapText("hello world", 1000, measure)
    expect(texts(result)).toEqual(["hello world"])
    expect(result.width).toBe(105)
    expect(result.truncated).toBe(false)
  })

  it("breaks between words, dropping the space at the break from the width", () => {
    // "hello world" is 105 wide; at 80 it breaks, and "hello" is 50 wide without its space.
    const result = wrapText("hello world foo", 80, measure)
    expect(texts(result)).toEqual(["hello", "world", "foo"])
    expect(result.lines[0].width).toBe(50)
  })

  it("puts as many words on a line as fit", () => {
    expect(texts(wrapText("a b c d e f", 30, measure))).toEqual(["a b", "c d", "e f"])
  })

  it("breaks at newlines and keeps empty lines, but not a trailing newline", () => {
    expect(texts(wrapText("one\n\ntwo\n", 1000, measure))).toEqual(["one", "", "two"])
    expect(wrapText("", 100, measure).lines).toEqual([])
  })

  it("keeps leading spaces", () => {
    expect(texts(wrapText("  indented", 1000, measure))).toEqual(["  indented"])
  })

  it("breaks a word wider than the line between its characters", () => {
    expect(texts(wrapText("abcdefghij xy", 40, measure))).toEqual(["abcd", "efgh", "ij", "xy"])
  })

  it("lets a long word overflow, ellipsized, when long-word breaking is off", () => {
    const result = wrapText("abcdefghij", 40, measure, { breakLongWords: false })
    expect(texts(result)).toEqual(["abc…"])
    expect(result.truncated).toBe(true)
  })

  it("lets a long word overflow untouched when both are off", () => {
    const result = wrapText("abcdefghij", 40, measure, { breakLongWords: false, ellipsis: null })
    expect(texts(result)).toEqual(["abcdefghij"])
    expect(result.lines[0].width).toBe(100)
  })

  it("wraps Chinese and Japanese, which have no spaces", () => {
    const result = wrapText("我们今天去公园散步", 60, measure)
    expect(result.lines.length).toBeGreaterThan(1)
    for (const line of result.lines) {
      expect(line.width).toBeLessThanOrEqual(60)
    }
    expect(texts(result).join("")).toBe("我们今天去公园散步")
  })

  it("wraps CJK without Intl.Segmenter too", () => {
    const result = wrapText("今天天气很好", 40, measure, { useSegmenter: false })
    expect(texts(result)).toEqual(["今天", "天气", "很好"])
  })

  it("breaks after a hyphen", () => {
    expect(texts(wrapText("well-known", 60, measure))).toEqual(["well-", "known"])
  })

  it("does not start a line with punctuation", () => {
    const lines = texts(wrapText("wait, what", 50, measure))
    expect(lines).toEqual(["wait,", "what"])
  })

  it("cuts to maxLines with an ellipsis on the last line", () => {
    const result = wrapText("one two three four five", 70, measure, { maxLines: 2 })
    expect(result.lines).toHaveLength(2)
    expect(result.lines[1].text.endsWith("…")).toBe(true)
    expect(result.lines[1].width).toBeLessThanOrEqual(70)
    expect(result.truncated).toBe(true)
  })

  it("does not mark text truncated when maxLines is just enough", () => {
    const result = wrapText("one two", 30, measure, { maxLines: 2 })
    expect(texts(result)).toEqual(["one", "two"])
    expect(result.truncated).toBe(false)
  })

  it("wraps Hebrew like any spaced script", () => {
    const result = wrapText("שלום עולם יפה", 50, measure)
    expect(texts(result)).toEqual(["שלום", "עולם", "יפה"])
  })
})

describe("truncateText", () => {
  it("returns text that fits unchanged", () => {
    expect(truncateText("abc", 30, measure, "…")).toBe("abc")
  })

  it("cuts as little as possible and ends in the ellipsis", () => {
    expect(truncateText("abcdef", 40, measure, "…")).toBe("abc…")
  })

  it("gives the bare ellipsis, or nothing, when even one character does not fit", () => {
    expect(truncateText("abc", 10, measure, "…")).toBe("…")
    expect(truncateText("abc", 5, measure, "…")).toBe("")
  })
})

describe("graphemes and break units", () => {
  it("never splits an emoji or a combining mark", () => {
    expect(splitGraphemes("é👍🏽a")).toEqual(["é", "👍🏽", "a"])
  })

  it("joins back into the paragraph", () => {
    const paragraph = "  Hello, wide-eyed 世界! "
    expect(breakUnits(paragraph, null).join("")).toBe(paragraph)
  })
})
