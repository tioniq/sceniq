# Sceniq

![npm version](https://img.shields.io/npm/v/@tioniq/sceniq)
![license](https://img.shields.io/npm/l/@tioniq/sceniq)
![types](https://badgen.net/npm/types/@tioniq/sceniq)
![tree-shakeable](https://badgen.net/bundlephobia/tree-shaking/@tioniq/sceniq)

**Sceniq** is a reactive, retained-mode 2D canvas library for TypeScript. You build a scene of views
(shapes, text, images, paths, layouts) once, bind their properties to
[eventiq](https://npmjs.com/package/@tioniq/eventiq) variables, and change the variables. The library works
out what has to be drawn again, and draws a frame only when something changed.

![The animation demo](docs/screenshots/animation.gif)

- **Reactive.** Every property of a view (location, size, colour, text, alpha, scale, rotation, visibility)
  takes a plain value or a variable. Set a variable and the views bound to it are marked changed; only the
  layers that hold them repaint. Views subscribe to their variables only while they are shown, so a view
  taken out of a layer holds nothing and can be collected, and disposing a scene lets go of everything.
- **Frames on demand.** A frame is requested only when something changed or an animation is running. An idle
  scene costs nothing: no loop, no redraws.
- **Layers and caching.** A scene composites surfaces, a surface composites layers, and each layer is an
  offscreen bitmap reused while nothing in it changed. A camera move redraws only the layers that follow the
  camera. `CachedView` keeps a complicated view as a bitmap at the resolution it is shown at.
- **Level of detail.** `ZoomLevelView` swaps a view for a simpler one when it gets small on screen,
  `LevelOfDetailView` builds an expensive view only while it is big enough to need it, and layers can skip
  laying out views that are far off screen.
- **Many small objects.** `ShapeBatch` holds tens or hundreds of thousands of shapes as rows of typed arrays
  (about 50 bytes each instead of a view's 2 KB), draws only those on screen through a spatial grid, hit-tests
  through it, and updates one item at a time. 200,000 tiles take 9 MB.
- **Labels that fit.** `LabelPlacer` places labels every frame only where they have room, by priority
  (selected, hovered, important, the rest), keeping them off other items' marks.
- **Input and camera.** Mouse, touch and pen through Pointer Events with pointer capture, two-finger pinch, wheel
  and keyboard zoom and pan, kinetic panning and double-click zoom, `fitBounds` and animated flights, hover and
  click per view, hit testing that follows scale and rotation, and stroke hit testing for curves. For a time axis,
  `attachRangeZoom` zooms and pans one axis through a range variable.
- **Export and diagnostics.** `scene.toBlob({ scale })` draws the scene again at more pixels for a sharp
  picture; `scene.onFrame` and `FrameStatsMonitor` report fps, frame time and the layers that redrew.
- **Text.** Wrapping with `Intl.Segmenter` (Chinese, Japanese and Thai wrap too), long words broken, right to
  left, line limits with an ellipsis, never squashed; laid out again when a web font finishes loading.
- **Sharp and sturdy.** The bitmap matches the screen's device pixels, at 125% and 150% too; a view or animation
  that throws is reported and skipped, and the rest of the frame is drawn.

## Installation

```bash
npm install @tioniq/sceniq @tioniq/eventiq @tioniq/disposiq
```

`@tioniq/eventiq` and `@tioniq/disposiq` are peer dependencies: your code shares their variables and
disposables with the library. React is an optional peer, needed only for `@tioniq/sceniq/react` (npm only:
the JSR package has the core and `/svg`).

The package is tree-shakeable ESM and CommonJS with types for both. Minified and gzipped (peers excluded,
`npm run size`): `Scene` alone 16 kB, a typical app (scene, shapes, text, paths, zoom-pan) 25 kB, `placeLabels`
alone 2 kB, everything 51 kB; `/svg` 11 kB and `/react` 16 kB, the scene included.

## Quick start

```html
<canvas id="canvas" style="width: 100%; height: 400px"></canvas>
```

```typescript
import {
  animationInterpolators,
  attachZoomPan,
  Point,
  RoundedRectangleView,
  Scene,
  Size,
  TextView,
  tween,
} from "@tioniq/sceniq"
import { createVar } from "@tioniq/eventiq"

const canvas = document.getElementById("canvas") as HTMLCanvasElement
const scene = new Scene(canvas.getContext("2d")!)
const surface = scene.createSurface()
const layer = surface.createLayer()

// Plain values and variables mix freely.
const size = createVar(80)
const hovered = createVar(false)

const box = new RoundedRectangleView({
  location: new Point(40, 40),
  size: new Size(80, 80),
  scale: size.map(s => s / 80),
  radius: 16,
  fillColor: hovered.map(h => (h ? "#ff7aa8" : "#6aa8ff")),
  hoverCursor: "pointer",
  onClick: () => tween(size, size.value === 80 ? 120 : 80, { duration: 500, easing: animationInterpolators.overshoot }),
})
box.hovered.subscribe(h => (hovered.value = h))
layer.add(box)

layer.add(
  new TextView({
    text: size.map(s => `Click the square (${Math.round(s)} px)`),
    location: new Point(40, 180),
    font: { size: 16, family: "system-ui, sans-serif" },
    color: "#333",
  }),
)

// Drag to pan, wheel or pinch to zoom, + and - keys.
const controls = attachZoomPan(scene, surface, { wheel: "zoom", minZoom: 0.25, maxZoom: 8 })

// Later: controls.dispose() removes the controls alone; scene.dispose() removes every listener (the
// controls' too), detaches every view and releases the layers' bitmaps.
```

Nothing above draws in a loop. Hovering sets one variable; clicking runs a tween for half a second; between
those the page draws no frames.

## Examples

Five demo apps live in [`example/`](example). Each page shows its own source (the *Show source* button), and
uses only the package's public entry points.

```bash
npm install
npm run example:dev      # http://localhost:5296
npm run example:build    # a static site in example/dist
```

| | |
|---|---|
| [![Node graph](docs/screenshots/graph.png)](example/graph/main.ts) | **[Node graph](example/graph/main.ts)**: 500 nodes and about 700 curved edges in a live force layout. Hover lights up a node's neighbours, click selects and centres it, drag moves it; labels appear by level of detail. `PathView`, derived variables, `attachZoomPan`, hit testing. |
| [![50k-shape map](docs/screenshots/map.png)](example/map/main.ts) | **[50k-shape map](example/map/main.ts)**: a procedural island of 50,000 tiles in one `ShapeBatch`: drawn through a spatial grid, glyphs over large tiles, a bitmap when far out; hover outlines a tile, a click recolours it. Landmarks build their illustrations on demand, and a minimap (a second surface) follows the camera. `ShapeBatch`, `LevelOfDetailView`, `skipOffscreenLayout`. |
| [![Overview of the map](docs/screenshots/map-overview.png)](example/map/main.ts) | **The same map zoomed out**: all 50,000 tiles on screen. The top bar's frame counter reads *idle*: nothing is drawn until something moves. |
| [![Time-series chart](docs/screenshots/chart.png)](example/chart/main.ts) | **[Time-series chart](example/chart/main.ts)**: three years of daily data. The visible range is one variable, driven by `attachRangeZoom`; lines, grid, tick labels, crosshair and tooltip derive from it. The legend is a `LinearLayout` of clickable rows. |
| [![Text playground](docs/screenshots/text.png)](example/text/main.tsx) | **[Text playground](example/text/main.tsx)**: wrapping widths, alignment, right-to-left Hebrew and Arabic, Japanese and Chinese without spaces, long words, line limits and ellipsis, edited live. Built with React and `<SceneCanvas>`. |
| [![Animations](docs/screenshots/animation.png)](example/animation/main.ts) | **[Animations](example/animation/main.ts)**: about sixty objects moved by `tween`: the interpolators side by side, waves of scale, rotation and colour, an overshooting entrance, procedurally drawn planets. |

`npm run screenshots` rebuilds the demos and captures these pictures with Playwright (see the comment at the
top of [`example/screenshots.mjs`](example/screenshots.mjs)).

## Concepts

### Scene, surface, layer

```
Scene        owns the <canvas>: size, device pixel ratio, pointer and keyboard input
 └─ Surface  an offscreen area placed in the scene, with its own Camera
     └─ Layer  an offscreen bitmap of views and drawables, in order
         └─ View / Drawable
```

- A **`Scene`** wraps one `<canvas>`. It keeps the bitmap matched to the element's CSS size and the device
  pixel ratio, turns pointer and keyboard events into input for its views, and composites its surfaces.
- A **`Surface`** (`scene.createSurface({ order, rect })`) covers the whole scene or a rectangle of it. It has
  a `Camera`. A minimap or a fixed overlay is a second surface.
- A **`Layer`** (`surface.createLayer(order, { attachCamera, skipOffscreenLayout, bitmap })`) holds views. A
  layer with `attachCamera: false` stays fixed to the screen and its units are CSS pixels: use it for axes,
  legends, tooltips and HUDs.
- A layer keeps its picture in a bitmap of its own and the surface copies it in, so a layer that did not
  change costs one image copy. While a layer repaints frame after frame (every camera layer during a pan or a
  zoom, a layer with an animation) that bitmap is never reused, so it paints straight into the surface
  instead, and a layer that drew nothing is not copied at all. `bitmap: "always"` keeps a layer in its bitmap
  (for views that erase or blend with what lies below them); `bitmap: "never"` paints a cheap layer straight
  into the surface every time.
- `new Scene(context, { maxPixelRatio: 2 })` caps the device pixels per CSS pixel the scene draws with: a
  phone at 3× then holds less than half the bitmap memory, and the browser stretches the canvas to the screen.
- `scene.drawNow()` draws a changed scene at once instead of in the next frame. A host that moves its own DOM
  over the canvas (markers, an SVG overlay) in its own animation frame calls it after setting the camera, so
  the canvas and the DOM never part by a frame.

### Clipped and scrolled layers

A layer can be limited to a rectangle of its surface and shifted by a scroll offset: `clip` (a `RectBounds` in
the surface's CSS pixels, or a variable of one) stops it painting and taking pointer input outside, and `scroll`
(a `Point` in CSS pixels, or a variable) moves its content up and left by that much. Hit testing follows the
scroll. Together they make a fixed header over a scrolled body, on one surface:

```typescript
const scrollY = createVar(0)
const scroll = scrollY.map(y => new Point(0, y))
const body = cssSize.map(s => new RectBounds(0, HEADER, s.width, Math.max(0, s.height - HEADER))) // CSS pixels
const rows = surface.createLayer(0, { attachCamera: false, clip: body, scroll })   // drawn as if not scrolled
const header = surface.createLayer(1, { attachCamera: false })                     // stays put

const scroller = chase(scrollY, { timeConstant: 70 })                              // eased scrolling
scene.pointerObserver.onWheel.subscribe(e => {
  if (!e.shiftKey) return
  e.preventDefault()
  scroller.set(Math.min(maxScroll(), Math.max(0, scroller.goal + e.delta.y)))
})
```

Rows draw at their own `y` (from `HEADER` down, unscrolled); changing `scrollY` repaints only the `rows` layer.
On a camera layer the scroll is applied on screen, in front of the camera. A second surface placed by `rect`
(`scene.createSurface({ rect })`) is the other way to cut out a region, with a camera of its own; it costs one
more bitmap.

### Views and variables

A `View` is a rectangle with a location, a `ViewBox` (its size rules), alpha, scale, rotation and hover state.
Shapes (`RoundedRectangleView`, `PathView`, `LineView`, `HexagonView`, `TriangleView`), `TextView`,
`ImageView` and the layouts are all views. A custom view overrides `doDraw`:

```typescript
class Star extends View {
  protected override doDraw(context: CanvasRenderingContext2D, state: DrawState) {
    const { width, height } = state.localBounds // draw in the view's own coordinates
    // …
  }
}
```

Every option that can change takes `VarOrVal<T>`: a value, or an eventiq variable the view follows. A view
also exposes its properties as variables (`view.location`, `view.hovered`, `view.alpha`…) and setters
(`view.location = new Point(…)`). When a variable changes, the view raises `onChanged`, its layer marks
itself dirty, and the next frame repaints that layer only. Derived variables (`a.map(…)`, `a.with(b).map(…)`)
make most bindings one line.

A view subscribes to its variables only while it is in a layer. A detached view holds no subscriptions, so
it cannot leak, and a hidden layout does not even follow its children. Removing or disposing a layer, or
disposing its surface or scene, detaches its views (their `onMounted` cleanups run) and releases its bitmap.

Hovering and pressing a view repaint nothing unless its picture depends on them: a `hoverScale`, a read of
`hovered` or `pressed` while laying out or drawing (detected for you), or `repaintOnPointerState()` called by
a custom view that shows its hover some other way.

### Frames on demand: the scheduler

All drawing runs on a `FrameScheduler`. It requests an animation frame only when something is scheduled,
then draws every scene that changed (a scene with nothing new is not even composited), and stops. Scenes
share `defaultScheduler`; pass `scheduler` in the options to give one its own (for example to drive it by
hand in tests).

An error thrown by a view's layout or drawing, an animation step or a frame listener goes to
`scheduler.onError` (`console.error` by default; set it, or pass `onError` to the constructor). The rest of
the frame is drawn, and an animation that threw is stopped, so one broken view never freezes the page or keeps
it drawing.

- `tween(variable, to, { duration, easing })` animates a variable: numbers, `Point`s and `Color`s blend by
  themselves, anything else with a `lerp`. A new tween of the same variable takes over from where it is.
  For a user whose system asks for reduced motion, tweens and camera animations jump to their end
  (`ignoreReducedMotion: true` for a change that is not motion).
- `chase(variable, { timeConstant, mode })` makes a variable follow a goal: `handle.set(goal)` can be called
  at any moment (every wheel tick, every pointer move) and the value turns toward the new goal from where it is,
  at the speed it has, instead of starting over as a tween would. `mode: "exponential"` (default) covers about
  63% of the distance per time constant; `"critical"` is a critically damped spring that starts from rest and
  never overshoots. It holds the frame loop only while moving, lands exactly on the goal, and jumps for reduced
  motion. Numbers and `Point`s move by themselves, anything else through `vector: { toArray, fromArray }`.
- `scheduler.animate(progress => …, { duration })` calls you once per frame.
- A frame runs in this order: the actions given to `scheduler.scheduleUpdate(action)`, then `onUpdate` (every
  `animate`, `tween`, `chase`, camera flight and glide steps here), then `onDraw`, where scenes draw. So what an
  animation step sets is painted in the same frame; listen to `onUpdate`, not `onDraw`, for your own steps.
- `scheduler.acquireAutoUpdate()` keeps frames coming until you call the release it returns: for a
  simulation or anything continuous.
- Easings: `animationInterpolators.linear`, `easeIn`, `easeOut`, `easeInOut`, `bounce`, `overshoot`, or
  your own `AnimationInterpolator` or function.

### Layout

A parent hands each child a `ViewBox` to fit in. Per axis, a box is a number, `"min"` (fit the content) or
`"max"` (fill the parent), within limits: `ViewBox.strictSize(size)`, `ViewBox.wrap()`,
`ViewBox.stretch()`, `ViewBox.fromOptional(width, height, minWidth, …)`.

- `Layout` stacks its children, sizes itself to the largest, and aligns them (`horizontalAlign`,
  `verticalAlign`: `"start" | "center" | "end"`) inside its `padding`.
- `LinearLayout` (and `HorizontalLayout`, `VerticalLayout`) lays them out in a row or column with a `gap`;
  `"max"` children share the space left.
- `Container` holds one child. A layout's `background` view covers its content box, so a card is a
  `Container` with a background around a padded layout.

A layer in which nothing changed, whose camera did not move and in which no font finished loading, is not laid
out at all. A layer that changed lays out its views each frame it is drawn, except those `skipOffscreenLayout`
lets keep their last layout.

### Level of detail

- **`skipOffscreenLayout: true`** on a layer: a view that has not changed and lies well off screen keeps its
  last layout instead of being laid out every frame.
- **`ZoomLevelView({ detailed, simplified, referenceWidth, simplifiedBelow })`** draws `simplified` while
  `referenceWidth` units are fewer than `simplifiedBelow` device pixels on screen, with hysteresis, and the
  pick is shared by every view of the surface so neighbours agree.
- **`LevelOfDetailView({ low, createHigh, lowResolutionWidth })`** always has the cheap `low` view, builds
  `high` as the view approaches the size where `low` would look poor, draws `low` until `high` is ready, and
  releases `high` when zoomed out. A `LevelOfDetailRegistry` caps how many are alive.
- **`CachedView({ child })`** draws its child once into a bitmap and reuses it until the child changes. The
  bitmap follows the device pixel ratio and the camera's zoom (in steps of √2), so it stays sharp.
- **`ViewportCache({ paint, margin, stretch, moving })`** is for content too costly to paint every frame of a
  pan, such as a continent's coasts and rivers: it paints the screen and a margin round it (`margin`, a share
  of the screen, default 0.25) into one bitmap at the screen's device pixels, slides and stretches that bitmap
  while the camera moves, and paints afresh when the view leaves the margin, zooms past `stretch` (default
  1.6) either way, or comes to rest: when the `moving` variable turns false, or `settleDelay` ms (default 150)
  after the camera's last change. At rest it lands on the screen pixel for pixel. `paint(context, area,
  pixelsPerUnit)` draws in world units; `refresh()` says the content changed; `dispose()` frees the bitmap.

### Many small objects: `ShapeBatch`

A view is a reactive object of its own (about 2 KB), which is right for nodes, cards and labels, and wrong for
fifty thousand map tiles. A `ShapeBatch` is one view holding many plain items: position, size, shape
(`rect`, `roundRect`, `circle`, `diamond`, `triangle`, `hexagon`), fill, stroke and an optional label.

```typescript
import { ShapeBatch, shapeKinds } from "@tioniq/sceniq"

const tiles = new ShapeBatch({ radius: 4, hoverCursor: "pointer", lod: { simplifyBelow: 8 } })
tiles.addMany(cells.map(cell => ({ x: cell.x, y: cell.y, width: 22, height: 22, kind: "roundRect", fill: cell.color })))
// or, for the fastest start, parallel typed arrays: fill holds indices from tiles.style("#6fae5a")
tiles.addArrays({ x, y, width, height, kind, fill })

tiles.onItemClick.subscribe(({ index }) => tiles.set(index, { fill: "#ff5d73" })) // one item changes
tiles.hoveredIndex.subscribe(index => showTooltip(index))                           // -1 when none
layer.add(tiles)
overlay.add(tiles.createHighlight({ stroke: "#fff", strokeWidth: 2 }))              // a layer of its own
```

- **Drawing** reads only the items in view from a uniform grid and groups them by fill, so a frame sets each
  colour once (`preserveOrder: true` keeps index order instead).
- **Level of detail** (`lod`), by an item's size on screen in device pixels: below `simplifyBelow` a plain
  rectangle, below `strokeBelow` no stroke, below `hideBelow` nothing; above `detailAbove` your
  `drawDetail(context, item)` adds detail; labels show when they fit. While the average item is under
  `cacheBelow` pixels, the whole batch is drawn once into a bitmap and panning costs one image.
- **Input** goes through the same grid: `hoveredIndex`, `onItemClick`, `indexAt(point)`, `query(rect)`. Hovering
  does not repaint the batch; `createHighlight` draws the hovered item in another layer.
- **Updates**: `set(index, patch)`, `move`, `remove`, `add`. Moving an item re-indexes that item alone.

Measured with `npm run bench` (headless Chromium, 1280 × 800, device pixel ratio 1, tiles 22 units on a
24-unit grid; frame times are the scene's draw call, medians of 60 frames after a 3-pixel pan):

| | 50,000 views | `ShapeBatch`, 50,000 | `ShapeBatch`, 200,000 |
|---|---|---|---|
| Memory (JS heap and typed arrays, after GC) | 107 MB (2.2 KB each) | 2.4 MB (51 B each) | 9.1 MB (48 B each) |
| Building | 180 ms | 14 ms | 29 ms |
| Frame, all on screen | 125 ms | 2.6 ms (cached bitmap; 26 ms uncached) | 2.9 ms (cached; 100 ms uncached) |
| Frame, zoomed in (864 tiles on screen) | 11 ms | 3.8 ms | 3.3 ms |
| Hit test (pointer move) | | 0.7 µs | 1.1 µs |
| `set(index, …)` | | 2 µs, then one 5 to 7 ms frame | |

The uncached figure is what the first frame at a new zoom step costs, and every frame while items change
when zoomed out that far.

### Paths and SVG path data

`PathView` draws a list of `PathCommand`s (`M`, `L`, `Q`, `C`, `Z`, absolute): build one with `polylinePath`,
`quadraticPath` or `cubicPath`, or parse SVG path data with `parsePathData`.

```typescript
const path = parsePathData("M10 10 h80 a10 10 0 0 1 10 10 v40 q0 20 -20 20 z")
layer.add(new PathView({ path, strokeColor: "#555", lineDash: [4, 3] }))
const box = polylinesBounds(flattenPath(path))           // and pathStart, pathEnd, distanceToPolylines
```

- `parsePathData` reads the whole grammar: `M L H V C S Q T A Z`, absolute and relative, repeated parameters
  without the letter, numbers such as `1e-3`, `.5.5` and `-1-2`, and packed arc flags. `H`/`V` become lines,
  `S`/`T` curves with the reflected control point, and arcs cubic curves (a quarter turn each at most).
  Data with an error is used up to the error, as browsers do.
- A `PathView` off screen costs next to nothing: its bounds come from the path flattened once per path value,
  it is not drawn, and on a layer with `skipOffscreenLayout` it is not even laid out. On screen the canvas
  strokes and dashes the whole path, the parts beyond the screen too, so a very long dashed curve seen close
  up costs in proportion to its full length at that zoom; split such a curve if that shows.

### Input

- Views: `onClick`, `hovered` and `pressed` variables, `hoverScale`, `hoverCursor`, `hittable`, `enabled`.
  Hit testing follows the view's scale and rotation and its parents'. `PathView` is hit along its stroke,
  with a tolerance in screen pixels; a `RoundedRectangleView` with `onClick` or `hoverCursor` is hit inside its
  rounded corners. A custom `hitTest` gets the view's laid-out `localBounds`. A press that moves more than
  `clickSlop` CSS pixels (scene option, default 5) is not a click. The click event's `pointerType` says what
  clicked (`"mouse"`, `"touch"` or `"pen"`), so a tap can open a sheet where a click opens a popover; a
  `ShapeBatch` item click has it too.
- `scene.pointerObserver`: `onPointerDown`, `onPointerMove`, `onPointerUp`, `onWheel`… with positions in CSS
  pixels, pointer ids and types, and per-pointer movement. Only the primary pointer reaches views; a second
  finger starts a gesture.
- `scene.keyboardObserver`: `onKeyDown`, `onKeyUp`. Nothing is prevented unless a handler calls
  `event.preventDefault()`, so Tab and browser shortcuts keep working on a focused canvas.
- `attachZoomPan(scene, surface, options)`: drag to pan (it carries on outside the canvas), pinch,
  `wheel: "pan" | "zoom"`, `ctrlWheel`, `minZoom`, `maxZoom`, `bounds` and `keepInView` (see the camera's pan
  limits below), `keys`, and `shouldPanStart` / `shouldHandleWheel` to leave some presses to your own
  handlers. `shouldPanStart(event, world)` gets the pointer event and the pressed point in world units, so it can
  hit-test your content: `shouldPanStart: (_, world) => !nodes.some(n => n.bounds.contains(world))`. Optional: `inertia: true` (a drag released
  while moving glides on and slows down) and `doubleClickZoom: true` (double-click or double-tap zooms in about
  the pointer, Shift zooms out). Touching the view stops a glide or a camera animation. While a drag pans, views'
  hover stays where it was (`scene.holdHover()`), so the highlight does not run across everything the drag
  passes; the release sets it again from where the pointer ended (`holdHover: false` turns that off). On a surface placed by
  `rect` (a minimap), positions are mapped into the surface, and where a surface with controls of its own lies
  on top, it takes the events.
- Clicks and double-clicks: with `doubleClickZoom` the scene holds a view's click back for a moment
  (`scene.clickDelay`, 350 ms), so a double-click only zooms and does not also click what is under the pointer
  twice; `doubleClickZoom: { suppressClicks: false }` keeps clicks immediate. A view that raises its own click
  events calls `event.deliverClick(dispatch)` to take part.

### Labels that fit: `LabelPlacer`

In a zoomable scene, labels collide. `LabelPlacer` decides each frame which labels to show: candidates are
sorted by tier (`"selected"`, `"hovered"`, `"important"`, `"normal"`) and `rank`, each is tried at its
`placements` in order (`"right"`, `"left"`, `"top"`, `"bottom"`, `"center"`), and kept only where its box
overlaps no label kept before and no obstacle (other items' marks; an item's own mark is skipped by `id`).
Selected and hovered labels are always shown. A uniform grid of screen cells keeps it cheap: 5,000 candidates
among 5,000 obstacles take a few milliseconds, and the placer reuses its buffers between frames.

```typescript
const placer = new LabelPlacer()
// in a screen-fixed view's doDraw, every frame:
const placed = placer.place(
  nodes.map(n => ({ x: n.screenX, y: n.screenY, gap: n.radius + 3, width: widthOf(n), height: 14,
    placements: ["right", "left"], tier: n === selected ? "selected" : n.hub ? "important" : "normal",
    rank: n.degree, id: n.id })),
  { obstacles: nodes.map(n => ({ ...boxOf(n), id: n.id })), bounds: { x0: 0, y0: 0, x1: width, y1: height } },
)
for (const label of placed) drawText(nodes[label.index].name, label.x, label.y)
```

The node-graph demo labels its 500 nodes this way. `placeLabels(candidates, options)` is the same for a single
call. The test suite checks that it reproduces, label for label, the hand-written placement it was modelled on.

### The camera

`surface.camera` is the transform from world units to the surface's pixels. At zoom 1 one world unit is one
CSS pixel; the device pixel ratio is included in `camera.matrix` for you and is never part of
`currentZoom`.

```typescript
camera.zoomTo(2)                                   // about the origin
camera.zoom(1.5, camera.getScreenCenterWorld())    // relative, about a world point
camera.panCenterTo(new Point(500, 300))
camera.panCenterToAnimated(target, { duration: 600, interpolator: animationInterpolators.easeInOut })
camera.zoomToAnimated(4, { duration: 400 })
camera.fitBounds(rect, { padding: 24, animate: true })  // fit a world rectangle, flying there
camera.flyTo(center, 3, { duration: 600 })             // centre and zoom together, zoom changing evenly
camera.setView(center, 3)                              // the same at once
camera.stopAnimation()                                 // one animation at a time; a new one takes over
const world = camera.cssToWorld(pointerEvent.viewportPosition) // CSS pixels → world (also deviceToWorld,
                                                               // worldToCss, worldToDevice)
camera.currentZoom.subscribe(zoom => …)            // a variable: bind label sizes to it
camera.addZoomInterceptor(createMinMaxZoomInterceptor(0.1, 10))
```

Every way of zooming respects the zoom interceptors (`attachZoomPan`'s `minZoom` and `maxZoom`): `zoom`,
`zoomTo`, `setMatrix`, the animations and `fitBounds`.

**Pan limits.** Pan interceptors keep the camera from losing the content. They are checked after every change
of the matrix, whatever made it: a drag, a wheel pan, a pinch, an inertial glide (which stops at the edge),
every step of `flyTo`, `fitBounds` or `panCenterToAnimated`, and `setMatrix`. An animation computes each step
from its start and end, so a step held at the edge does not throw the others off, and it ends inside the limits.

```typescript
attachZoomPan(scene, surface, { bounds: contentBounds, keepInView: 80 })   // the simple way
camera.addPanInterceptor(createBoundsPanInterceptor(contentBounds, 80))     // the same, by hand
camera.addPanInterceptor(({ translation }) =>                               // your own rule: never past
  new Point(Math.min(translation.x, 0), translation.y))                     // the world's left edge (x 0)
camera.applyPanLimits()                                                     // after the limits change
```

`createBoundsPanInterceptor(bounds, keepInView)` keeps at least `keepInView` CSS pixels of `bounds` (world
units, a value or a variable) on screen along each axis, or all of it where it is smaller. The default,
`Infinity`, keeps the content wholly in view while it fits and covering the screen when it does not. With
`attachZoomPan`'s `bounds` a changed variable and a resize apply the limit again by themselves; with your own
interceptor call `camera.applyPanLimits()` when what it depends on changes. Correcting the matrix in
`onMatrixChanged` is no longer needed.

### One-axis zoom: `attachRangeZoom`

The camera zooms both axes together. A time chart or a timeline zooms only its time axis, so it does not use the
camera: it keeps the visible stretch of time in a variable, draws in screen-fixed layers (`attachCamera: false`)
from that variable, and lets `attachRangeZoom` drive it.

```typescript
const range = createVar({ start: 0, end: 365 })            // days on show
const zoom = attachRangeZoom(scene, range, {
  bounds: { start: 0, end: 1095 },                         // never beyond the data
  minSpan: 14,                                             // nor narrower than two weeks
  pixels: plot.map(p => ({ start: p.left, end: p.left + p.width })), // where the range is drawn
  shouldPanStart: e => insidePlot(e.viewportPosition),
})
const xOf = (day: number) => zoom.pixelOf(day)             // or your own arithmetic on range.value

zoom.zoomBy(2)                                             // in, about the middle, eased
zoom.panBy(-30)                                            // a month back, eased
zoom.setRange({ start: 700, end: 800 }, true)              // fly there
zoom.fit()                                                 // show all of bounds
```

- The wheel zooms about the value under the pointer, eased with `timeConstant` (default 90 ms); ticks that
  arrive while it moves add to where it is going. A trackpad's small deltas zoom in proportion
  (`wheelZoom: { speed, pinchBoost }`, as for `attachZoomPan`). Ctrl+wheel and trackpad pinches zoom too.
  The zoom for a wheel delta of `d` pixels is `2^(d × speed)`, so a step of a given factor per mouse tick
  (100 pixels in most browsers) is `speed = log2(factor) / 100`: ×1.25 a tick is `Math.log2(1.25) / 100`,
  about 0.0032; the default, 0.002, is ×1.15 a tick.
- A sideways swipe (`swipe`, on by default) and Shift+wheel (`shiftWheel: "pan"`) pan; `shiftWheel: "none"`
  leaves Shift+wheel to you, for scrolling rows vertically.
- A drag pans and, released while moving, glides on (`inertia`, on by default); two fingers pinch-zoom and pan
  (`pinch`); `+` and `-` zoom (`keys`). A press ends any motion.
- `bounds`, `minSpan` and `maxSpan` (values or variables) limit every change, the commands' too; a changed limit
  applies at once. `clampRange(range, limits)` is the same rule for your own code.
- `shouldPanStart` and `shouldHandleWheel` leave presses and wheel events to other handlers, as in
  `attachZoomPan`. `shouldPanStart(event, value)` gets the pointer event (`viewportPosition` in CSS pixels from
  the canvas) and the range's value under the pointer, so a press on a mark can select it instead of panning:
  `shouldPanStart: (e, value) => markAt(value, e.viewportPosition.y) === null`. `dragging` is a variable, for a
  grab cursor; `goal` is where an eased change is going.
- For a user who prefers reduced motion, eased zooms, flights and glides are jumps (`ignoreReducedMotion`).
- `axis: "y"` drives a vertical range instead.

The range variable is read back at every step, so writing it yourself (a new data set) is fine. The chart demo
uses it.

Rows that scroll across the axis (a timeline's lanes, dragged up and down while the years pan sideways) are a
pointer handler of your own beside it, writing a scroll variable through a `chase`: `jump` follows the finger
exactly, `set` eases a wheel or a key, and the rows draw in a layer with that `scroll` and a `clip`.

```typescript
const scrollY = createVar(0)
const rows = chase(scrollY, { timeConstant: 70 })
const clampScroll = (y: number) => Math.min(maxScroll(), Math.max(0, y))
scene.pointerObserver.onPointerMove.subscribe(e => {
  if (zoom.dragging.value) rows.jump(clampScroll(scrollY.value - e.movement.y))   // with the drag
})
scene.pointerObserver.onWheel.subscribe(e => {
  if (!e.shiftKey) return                                    // with shiftWheel: "none"
  e.preventDefault()
  rows.set(clampScroll(rows.goal + e.delta.y))               // eased
})
```

### Theme colours from CSS

A canvas does not follow the page's stylesheet, so a scene that should match a light and a dark theme reads its
colours from CSS and reads them again when the theme changes.

```typescript
readCssColor("--accent")                                   // "rgba(37, 99, 235, 1)": a custom property
readCssColor("color-mix(in oklch, var(--accent) 30%, transparent)")
resolveCssColor("oklch(0.7 0.1 200)")                      // a Color (channels 0 to 255), or null

const accent = createCssColorVar("--accent")               // a variable of rgba() strings
const palette = createThemeVar(() => ({ ink: readCssColor("--ink"), rule: readCssColor("--rule") }), {
  equals: (a, b) => a.ink === b.ink && a.rule === b.rule,
})
new PathView({ strokeColor: accent, … })                   // repaints when the theme changes
```

- `resolveCssColor` takes any CSS colour, `var(--x)`, `currentColor`, `light-dark()` or a custom property's name
  alone; custom properties resolve in the styles of `options.element` (default `<html>`). The browser computes the
  colour; plain `rgb()` and hex results are read exactly, other spaces (`oklch`, `color(srgb …)`) are painted into
  a one-pixel canvas and read back, which rounds a translucent colour's channels slightly.
- `readCssColor` gives an `rgba()` string, or `options.fallback` (default black) when the colour cannot be read.
- `createThemeVar(read, options)` reads again when `prefers-color-scheme` changes or when the root element's
  `class`, `style`, `data-theme` or `data-color-scheme` changes (`attributes`, `media`, `element` to change
  what is watched). It watches only while subscribed (a view bound to it, `startPersistent()`), so it needs no
  disposing; keep it subscribed for as long as it is used. Unwatched, a read checks those attributes and media
  queries and returns the last value while they are unchanged, and a value read again that `equals` the last
  keeps the last object, so reading it in a draw loop builds nothing new.
- Without a DOM (plain Node, tests) hex and `rgb()` values are still read; anything else gives the fallback.

### Export and diagnostics

```typescript
const blob = await scene.toBlob({ scale: 2, background: "#fff" })  // or toDataURL, type, quality
const monitor = new FrameStatsMonitor(scene)                       // fps, frameMs, maxFrameMs, redrawnLayers
monitor.stats.subscribe(s => (readout.textContent = `${s.fps} fps · ${s.frameMs} ms`))
scene.onFrame.subscribe(frame => console.log(frame.time, frame.redrawnLayers))
```

An export draws the scene again with the device pixel ratio multiplied by `scale`, so text, strokes and cached
bitmaps are sharp, then puts the canvas back before returning; the scale shrinks if the browser could not
hold a canvas that large. `FrameStatsMonitor.stats` changes on a timer (every 500 ms) and only when a figure
changed, so it can be shown inside the scene itself without causing frames. The demos' top bar uses it.

## API overview

The complete reference is generated by typedoc: `npm run docs` writes it into `docs/api` (not committed; it is
built again before each publish).

| Area | Exports |
|---|---|
| Core | `Scene`, `Surface`, `Layer`, `FrameScheduler`, `defaultScheduler`, `LiveObject`, `TimeSlicedQueue` |
| Camera | `Camera` (`fitBounds`, `flyTo`, `setView`, `cssToWorld`), `attachZoomPan`, `createMinMaxZoomInterceptor`, `addPanInterceptor`, `createBoundsPanInterceptor`, `attachRangeZoom`, `clampRange` |
| Input | `PointerObserver`, `KeyboardObserver`, `PointerActionEvent`, `pinchStep`, `wheelZoomFactor` |
| Views | `View`, `Drawable`, `TextView`, `ImageView`, `PathView` (`CurveView`), `RoundedRectangleView`, `LineView`, `HexagonView`, `TriangleView`, `ArrowView`, `ButtonView`, `AsyncView`, `BlurredView`, `StrokeRectangleView` |
| Level of detail | `CachedView`, `ViewportCache`, `ZoomLevelView`, `LevelOfDetailView`, `LevelOfDetailRegistry` |
| Many objects | `ShapeBatch`, `shapeKinds` |
| Labels | `LabelPlacer`, `placeLabels` |
| Diagnostics | `Scene.onFrame`, `FrameStatsMonitor`, `scene.toBlob`, `scene.toDataURL` |
| Layout | `Layout`, `LinearLayout`, `HorizontalLayout`, `VerticalLayout`, `Container`, `ViewContainer`, `ViewBox`, `LayoutContext` |
| Animation | `tween`, `chase`, `lerpNumber`, `lerpPoint`, `lerpColor`, `AnimationInterpolator`, `animationInterpolators`, `prefersReducedMotion` |
| Text | `TextFont`, `wrapText`, `truncateText`, `relayoutAllViews` |
| Colour | `Color`, `readCssColor`, `resolveCssColor`, `createThemeVar`, `createCssColorVar` |
| Geometry | `Point`, `Size`, `RectBounds`, `Line`, path helpers (`parsePathData`, `polylinePath`, `quadraticPath`, `cubicPath`, `flattenPath`, `polylinesBounds`, `pathStart`, `pathEnd`, `distanceToPolylines`) |
| Images | `ImageSource`, `staticImageSource`, `SharedLoads`, `DrawableImage` |
| `@tioniq/sceniq/svg` | `parseSvg`, `SvgContainerView`, `drawItems`, `itemToRawSvg` |
| `@tioniq/sceniq/react` | `SceneCanvas`, `useScene` |

## React

```tsx
import { attachZoomPan, Point, TextView } from "@tioniq/sceniq"
import { SceneCanvas } from "@tioniq/sceniq/react"
import { createVar } from "@tioniq/eventiq"
import { useEffect } from "react"

const label = createVar("Hello")

export function Greeting({ name }: { name: string }) {
  // React sets the variable; the canvas follows it without re-rendering or rebuilding the scene.
  useEffect(() => {
    label.value = `Hello, ${name}`
  }, [name])

  return (
    <div style={{ height: 300 }}>
      <SceneCanvas
        setup={scene => {
          const surface = scene.createSurface()
          surface.createLayer().add(new TextView({ text: label, location: new Point(20, 20) }))
          return attachZoomPan(scene, surface) // disposed with the scene
        }}
      />
    </div>
  )
}
```

`<SceneCanvas>` renders a focusable `<canvas>` that fills its parent, creates a scene on mount, calls `setup`,
and disposes both on unmount; `deps` sets it up again on a new scene, `options` are the scene's options, and
`sceneRef` / `canvasRef` hand you the scene and the element. Other props go to the `<canvas>`. For your own
canvas element there is the hook: `useScene(ref, setup, deps, options)`. Mounting twice (StrictMode, hot reload)
leaves nothing behind: the first scene and everything bound in it are disposed. The entry is marked
`"use client"`, so it imports from a Next.js server component file.

## Limitations

- **A view costs a couple of kilobytes.** Every view is a reactive object with its own variables (about 2.4 KB,
  3 KB while shown), so 50,000 views take some 110 to 150 MB and lay out slowly. For tens of thousands of
  shapes use a `ShapeBatch` (about 50 bytes an item), as the map demo does, or draw many shapes per custom view.
- **A batch is flat.** Items of a `ShapeBatch` are boxes with one of six shapes, colours and a label; anything
  richer goes in `drawDetail` or in views. Overlapping items of different fills draw in style order unless
  `preserveOrder` is set, and the topmost item for hit testing is the one with the highest index.
- **Memory per layer.** Every surface and every layer is a full-size offscreen bitmap: at 4K with a device
  pixel ratio of 2, each one is about 33 MB. Use few layers, and split them by how often they change.
- **Whole-layer repaints.** A change repaints its whole layer; there are no dirty rectangles. Put things that
  change often (hover highlights, animations) in their own layer, away from large static content. A layer
  that painted straight into the surface during a pan paints into its bitmap once more on the next frame
  the surface redraws.
- **Linear hit testing of views.** Pointer input walks a layer's views from the top; only `ShapeBatch` items
  have a spatial index. Thousands of hittable views per layer are fine, hundreds of thousands are not.
- **2D canvas only.** No WebGL, no workers, no `OffscreenCanvas` rendering, and no server-side rendering.
  Every entry imports in plain Node (for server-rendered apps and tests), but a `Scene` needs a DOM document.
- **Labels are greedy.** `LabelPlacer` keeps the first label that fits and never moves it to make room for two
  others; a label can only sit at the placements it is given.
- **Measured on one machine.** The `ShapeBatch` figures come from headless Chromium on a desktop PC; a browser
  with a GPU-backed canvas draws shapes at a different cost. Run `npm run bench` on yours.
- **Uniform camera.** The camera zooms both axes together. A chart that zooms only its time axis, like the
  chart demo, keeps its own range variable, drives it with `attachRangeZoom` and draws in a screen-fixed layer.
- **Browsers.** Chrome and Edge 99+, Firefox 116+, Safari 16+ (`roundRect`, `fontBoundingBoxAscent`, Pointer
  Events). Without `Intl.Segmenter` text wraps at spaces only. `BlurredView` and `toBlurred` need canvas
  `filter`, which some Safari versions lack; there they draw unblurred. The exact device-pixel bitmap size
  needs `devicePixelContentBoxSize` (Chrome, Firefox); elsewhere it is the CSS size times the ratio.
- **0.x.** The API may still change before 1.0; see [CHANGELOG.md](CHANGELOG.md).

## Development

```bash
npm test                 # vitest
npm run lint             # biome
npm run typecheck        # the sources, the tests and the demos
npm run test:smoke       # build, then import the built package in a browser-like and a plain Node environment
npm run check:package    # build, then publint and arethetypeswrong (ESM, CommonJS and every subpath)
npm run size             # build, then the gzip size of typical imports, against budgets
npm run bench            # ShapeBatch against one view per tile, and a pan over six layers, in Chromium (needs Playwright)
```

### Publishing

npm releases are published by hand (`npm run run:publish:npm`, which builds, lints, tests and checks the
package first). JSR releases are published by GitHub Actions: pushing a version tag (`git tag v0.1.1 && git
push origin v0.1.1`) runs [`.github/workflows/publish-jsr.yml`](.github/workflows/publish-jsr.yml), which
checks that `jsr.json` has the tag's version and runs `npx jsr publish`, signed in with the workflow's GitHub
OIDC token (no secret to store). Bump `version` in `package.json` and `jsr.json` together before tagging.

One-time setup, before the first tag: on jsr.io, create the package `@tioniq/sceniq` in the `@tioniq` scope
if it is not there yet ([jsr.io/new](https://jsr.io/new)), then on
[jsr.io/@tioniq/sceniq](https://jsr.io/@tioniq/sceniq) open **Settings** and, under **GitHub repository**,
link it to `tioniq/sceniq`. A scope admin has to do it; until then the workflow's publish is refused.

## License

[MIT](LICENSE)
