import {
  Container,
  HorizontalLayout,
  type Layer,
  RoundedRectangleView,
  type TextAlignment,
  type TextDirection,
  TextView,
  VerticalLayout,
  Point,
  ViewBox,
} from "@tioniq/sceniq"
import { SceneCanvas } from "@tioniq/sceniq/react"
import { createVar, type Var } from "@tioniq/eventiq"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { createRoot } from "react-dom/client"
import { createDemoPage } from "../shared/page"
import source from "./main.tsx?raw"

const page = createDemoPage({
  id: "text",
  title: "Text playground",
  description:
    "TextView wraps to the width it is given: between words (found with Intl.Segmenter, so Japanese and Chinese wrap too), " +
    "inside words that are wider than the line, with a line limit and an ellipsis instead of squashing, and right to left. " +
    "This page is React: <SceneCanvas> owns the scene, and the controls set eventiq variables the views are bound to, " +
    "so a change re-lays out only the text, without re-rendering React or rebuilding the scene.",
  source,
  hint: "Type in the box, drag the sliders; every view below follows the same variables",
})
// React renders its own canvas into the page.
page.canvas.remove()

const defaultText =
  "Canvas text that wraps to the width it is given. Very long words like electroencephalographically break " +
  "between characters when they have to, and text that runs past the line limit ends in an ellipsis."

/** The variables the canvas views are bound to; React only ever sets them. */
const settings = {
  text: createVar(defaultText),
  width: createVar(320),
  align: createVar<TextAlignment>("start"),
  direction: createVar<TextDirection>("ltr"),
  maxLines: createVar<number | null>(null),
  ellipsis: createVar(true),
  fontSize: createVar(16),
  family: createVar("system-ui, sans-serif"),
}

const samples: { caption: string; text: string; direction: TextDirection }[] = [
  {
    caption: "Right to left (Hebrew)",
    text: "שלום עולם! זהו טקסט מימין לשמאל שנשבר לשורות לפי הרוחב, עם מספרים כמו 2026 באמצע המשפט.",
    direction: "rtl",
  },
  {
    caption: "Right to left (Arabic)",
    text: "مرحبا بالعالم، هذا نص من اليمين إلى اليسار يلتف تلقائيا حسب عرض السطر.",
    direction: "rtl",
  },
  {
    caption: "No spaces (Japanese, Chinese)",
    text: "日本語の文章には単語の間に空白がありませんが、行の幅に合わせて自然に折り返されます。中文也可以按宽度自动换行。",
    direction: "ltr",
  },
  {
    caption: "Words wider than the line",
    text: "Supercalifragilisticexpialidocious and pneumonoultramicroscopicsilicovolcanoconiosis",
    direction: "ltr",
  },
]

const captionFont = { size: 12, weight: 600, family: "system-ui, sans-serif" } as const

/** A text box: the text at a fixed width over a dashed frame the size of its bounds. */
function textBox(text: Var<string> | string, width: Var<number>, direction: Var<TextDirection> | TextDirection) {
  const view = new TextView({
    text,
    direction,
    align: settings.align,
    maxLines: settings.maxLines,
    ellipsis: settings.ellipsis,
    color: "#e6e9ef",
    font: { size: settings.fontSize, family: settings.family, lineHeight: settings.fontSize.map(s => Math.round(s * 1.4)) },
    // The width is part of the view's box, so a new width lays the text out again. Subscribed while
    // the view is in a layer only, so a scene set up again (StrictMode, hot reload) leaves nothing behind.
    onMounted: () =>
      width.subscribe(w => {
        view.viewBox = new ViewBox(w, "min", w, 0, w, Number.POSITIVE_INFINITY)
      }),
  })
  return new Container({
    background: new RoundedRectangleView({
      viewBox: ViewBox.stretch(),
      strokeColor: "#3a4558",
      fillColor: "rgba(29, 36, 48, 0.6)",
      lineWidth: 1,
      lineDash: [5, 4],
      radius: 4,
    }),
    child: view,
  })
}

function caption(text: Var<string> | string) {
  return new TextView({ text, font: captionFont, color: "#8d97a8" })
}

function build(layer: Layer): void {
  const sampleWidth = settings.width.map(w => Math.min(w, 340))
  layer.add(
    new HorizontalLayout({
      location: new Point(32, 28),
      gap: 56,
      children: [
        new VerticalLayout({
          gap: 10,
          children: [
            caption(
              settings.width
                .with(settings.maxLines)
                .map(([w, lines]) => `Your text · ${w}px wide${lines ? ` · at most ${lines} lines` : ""}`),
            ),
            textBox(settings.text, settings.width, settings.direction),
          ],
        }),
        new VerticalLayout({
          gap: 10,
          children: samples.flatMap((sample, i) => [
            caption(sample.caption),
            textBox(sample.text, sampleWidth, sample.direction),
            ...(i < samples.length - 1 ? [new RoundedRectangleView({ viewBox: ViewBox.strict(1, 10) })] : []),
          ]),
        }),
      ],
    }),
  )
}

function Controls() {
  const [text, setText] = useState(defaultText)
  const [width, setWidth] = useState(320)
  const [align, setAlign] = useState<TextAlignment>("start")
  const [direction, setDirection] = useState<TextDirection>("ltr")
  const [maxLines, setMaxLines] = useState(0)
  const [ellipsis, setEllipsis] = useState(true)
  const [fontSize, setFontSize] = useState(16)
  const [family, setFamily] = useState("system-ui, sans-serif")

  // React state flows into the variables; the canvas follows them by itself.
  useEffect(() => void (settings.text.value = text), [text])
  useEffect(() => void (settings.width.value = width), [width])
  useEffect(() => void (settings.align.value = align), [align])
  useEffect(() => void (settings.direction.value = direction), [direction])
  useEffect(() => void (settings.maxLines.value = maxLines > 0 ? maxLines : null), [maxLines])
  useEffect(() => void (settings.ellipsis.value = ellipsis), [ellipsis])
  useEffect(() => void (settings.fontSize.value = fontSize), [fontSize])
  useEffect(() => void (settings.family.value = family), [family])

  return (
    <>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={2} />
      <label>
        Width
        <input type="range" min={60} max={560} value={width} onChange={e => setWidth(+e.target.value)} />
        {width}px
      </label>
      <label>
        Size
        <input type="range" min={10} max={28} value={fontSize} onChange={e => setFontSize(+e.target.value)} />
        {fontSize}px
      </label>
      <label>
        Align
        <select value={align} onChange={e => setAlign(e.target.value as TextAlignment)}>
          {["start", "center", "end", "left", "right"].map(a => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <label>
        Direction
        <select value={direction} onChange={e => setDirection(e.target.value as TextDirection)}>
          <option>ltr</option>
          <option>rtl</option>
        </select>
      </label>
      <label>
        Max lines
        <input type="number" min={0} max={20} value={maxLines} onChange={e => setMaxLines(+e.target.value)} style={{ width: 52 }} />
      </label>
      <label>
        <input type="checkbox" checked={ellipsis} onChange={e => setEllipsis(e.target.checked)} />
        Ellipsis
      </label>
      <label>
        Font
        <select value={family} onChange={e => setFamily(e.target.value)}>
          <option value="system-ui, sans-serif">Sans</option>
          <option value="Georgia, serif">Serif</option>
          <option value="ui-monospace, Consolas, monospace">Mono</option>
        </select>
      </label>
    </>
  )
}

function App() {
  return (
    <>
      <SceneCanvas
        style={{ position: "absolute", inset: 0 }}
        setup={scene => {
          page.watch(scene)
          return build(scene.createSurface().createLayer(0, { attachCamera: false }))
        }}
      />
      {createPortal(<Controls />, page.controls)}
    </>
  )
}

createRoot(page.host).render(<App />)
