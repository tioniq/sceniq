# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] - 2026-12-09

### Added

- **`ViewportCache`**, a drawable for content too costly to paint on every frame of a pan (a map's coasts,
  rivers and borders): painted once into a bitmap covering the screen and a margin, slid and stretched while
  the camera moves, and painted afresh, pixel for pixel, when the view leaves the margin, zooms past
  `stretch`, or comes to rest (a `moving` variable turning false, or `settleDelay` after the last camera
  change). `refresh()` and `dispose()`.
- **`SceneOptions.maxPixelRatio`** (a number or a variable): the most device pixels per CSS pixel the scene
  draws with, whatever the screen's ratio. Cameras, surfaces and screen-fixed layers follow the capped ratio;
  an export's scale multiplies it.
- **`scene.drawNow()`**: draws a changed scene at once instead of in the next animation frame, for a host
  that moves its own DOM over the canvas in its own frame.

### Fixed

- `camera.setMatrix` without zoom limits took a matrix exactly only most of the time: `limitZoom` divides and
  multiplies by the current zoom, and a last-bit difference rescaled the matrix about the screen's middle.
  Only a real limit now moves it.

## [0.2.2] - 2026-12-06

### Fixed

- **Animations show in the frame that computed them.** Scenes drew in `FrameScheduler.onUpdate` and, having
  subscribed first, before the `animate` / `tween` / `chase` / glide steps of the same frame, so every step
  appeared one frame late. Scenes now draw in a new last phase, `scheduler.onDraw`, after `scheduleUpdate`
  actions and `onUpdate`. Stepping through `scheduleUpdate(action)` as a workaround is no longer needed.

## [0.2.1] - 2026-12-06

### Added

- **Pan limits on the camera.** `camera.addPanInterceptor(interceptor)`, beside `addZoomInterceptor`: an
  interceptor sees the matrix every change would leave (pans, zooms, `setMatrix`, each step of an animation)
  and may move its translation. `createBoundsPanInterceptor(bounds, keepInView)` keeps at least `keepInView`
  CSS pixels of a world rectangle on screen (default `Infinity`: wholly in view while it fits, covering the
  screen when not). `attachZoomPan` takes `bounds` and `keepInView` for the same, following a bounds variable
  and resizes; an inertial glide stops at the edge. `camera.applyPanLimits()` applies them again after they
  change. `camera.pan` now returns whether it moved.
- **`parsePathData(d)`**: SVG path data into `PathCommand`s, the whole grammar (`M L H V C S Q T A Z`, relative
  and absolute, implicit repeats, `1e-3`, `.5.5`, `-1-2`, packed arc flags), with arcs as cubic curves.
- **`pointerType` on click events**: `ViewClickEvent.pointerType` (`"mouse"`, `"touch"`, `"pen"`) from the
  pointer that clicked, also on clicks held back by `clickDelay`, and on `ShapeBatchItemEvent` for item clicks.
- `shouldPanStart` gets a second argument: the pressed point in world units for `attachZoomPan`, the range's
  value under the pointer for `attachRangeZoom`.

### Changed

- `createThemeVar` read unwatched returns its last value while the watched attributes and media queries are
  unchanged, and keeps the last object when a new read `equals` it, instead of calling `read` on every read.

- Size budgets: the typical app is 25.1 kB gzipped (was 24.5) and everything 50.7 kB (was 48.6).

### Documentation

- `PathView` off screen: not drawn, its bounds cached per path, not laid out with `skipOffscreenLayout`; the cost
  of a long dashed curve on screen.
- `attachRangeZoom`: how a factor per wheel tick maps to `wheelZoom.speed`, `shouldPanStart` hit-testing, and
  rows scrolled across the axis with a pointer handler and `chase`.

## [0.2.0] - 2026-12-06

### Added

- **`attachRangeZoom(scene, range, options)`**: zoom and pan along one axis by driving a `{ start, end }`
  variable instead of the camera, for time charts and timelines that draw in a screen-fixed layer. Wheel zoom
  about the pointer, eased (`timeConstant`), with trackpad deltas in proportion; drag pan with an inertial glide;
  sideways swipes and Shift+wheel pan; pinch; `+`/`-` keys; `bounds`, `minSpan` and `maxSpan`, values or
  variables; `shouldPanStart` and `shouldHandleWheel` filters; reduced motion turns easing and glides into jumps.
  The returned `RangeZoom` has `zoomBy`, `panBy`, `setRange(range, animate)`, `fit`, `stop`, `valueAt`,
  `pixelOf`, `goal`, `animating` and a `dragging` variable. `clampRange(range, limits)` applies the same limits.
- **`chase(variable, options)`**: a value that follows a goal with a time constant, exponentially or as a
  critically damped spring (`mode`). A new goal mid-flight turns the value from where it is, at its speed,
  instead of starting over as `tween` does. Holds the frame loop only while moving, lands exactly, jumps for
  reduced motion; numbers and `Point`s by themselves, other values through `vector`.
- **Clipped and scrolled layers.** The layer options `clip` (a `RectBounds` in the surface's CSS pixels) and
  `scroll` (a `Point`), each a value or a variable: a layer paints and takes pointer input only inside its clip,
  and its content is shifted by its scroll, hit testing included. A fixed header over a scrolled body needs no
  second surface. `layer.clip` reads the rectangle.
- **Colours from CSS.** `resolveCssColor` and `readCssColor` turn any CSS colour (`oklch()`, `color-mix()`,
  `var(--x)`, a custom property's name, `currentColor`) into a `Color` or an `rgba()` string a canvas takes, and
  degrade to hex and `rgb()` parsing and a fallback without a DOM. `createThemeVar(read)` and
  `createCssColorVar(color)` are variables read again when `prefers-color-scheme` or the root element's `class`,
  `style` or `data-theme` changes, watching only while subscribed.
- `Color.toRgbaString()`.

### Changed

- The chart demo drives its range with `attachRangeZoom`.
- Size budgets: `Scene` alone is 16.2 kB gzipped (was 15.9) and everything 48.6 kB (was 44.4).

## [0.1.3] - 2026-12-06

### Changed

- The last explicit return types JSR asked for; the first release published to JSR. No behaviour change.

## [0.1.2] - 2026-12-06

### Changed

- Explicit types on the public API, so the package publishes to JSR; no behaviour change.

## [0.1.1] - 2026-12-06

### Fixed

- **Scaled exports draw constant-width paths in proportion.** `scene.toBlob` / `toDataURL` with `scale` drew
  `PathView` lines with `constantScreenWidth`, their dashes and their arrowheads `scale` times too thin; they
  now look as on screen, only larger. The ratio comes from the surface a path is drawn in, not the window.
- **Hover holds still while a drag pans.** Under `attachZoomPan`, the highlight ran across every item a
  panning drag passed. Views' hover now stays where it was for the length of the drag, a press that turns
  into a pan no longer stays `pressed`, and the release sets the hover from where the pointer ended.
  `attachZoomPan(…, { holdHover: false })` keeps the old behaviour.
- `parseSvg` throws a clear error where there is no `DOMParser` (plain Node) instead of returning `null`,
  which its type did not admit.
- A layer sorts its views once when many of their `order` variables change together (a selection lifting
  hundreds of items), not once per change.

### Changed

- **Pans and zooms no longer copy every layer.** A layer that repaints frame after frame (every camera layer
  during a pan or a zoom, a layer with an animation) paints straight into its surface instead of into its
  own bitmap first, saving a full-size image copy per layer per frame; it goes back to its bitmap on the next
  frame the surface redraws without it changing, so layers that do not change are still reused. A layer that
  drew nothing is not copied at all. This matters most where the canvas is rasterised in software (some
  phones, virtual machines, headless browsers): a pan over six layers in headless Chromium went from about
  7.9 to 5.8 ms a frame (`npm run bench -- 2000 layers`).

### Added

- The layer option `bitmap` (`"auto"`, the default, `"always"` or `"never"`; type `LayerBitmapMode`).
  `"always"` keeps the old behaviour, for layers whose views erase or blend with what lies below them.
- `scene.holdHover()`, which keeps views' hover where it is until released, `scene.clickSlop`, and
  `view.cancelPress()`.
- JSR releases are published from GitHub Actions when a version tag is pushed.

## [0.1.0] - 2026-12-06

The first release.

### Added

- **Scene graph.** `Scene` (one `<canvas>`, kept at the device pixel ratio), `Surface` (an area with its own
  `Camera`), `Layer` (an offscreen bitmap reused while nothing in it changed) and `View`.
- **Reactive views.** Every changing option takes a value or an [eventiq](https://npmjs.com/package/@tioniq/eventiq)
  variable; views subscribe only while shown, and disposing a scene, surface or layer lets go of everything.
- **Frames on demand.** A shared `FrameScheduler` draws only scenes and layers that changed, and stops when
  nothing moves. Errors in views, animations and frame listeners go to `onError` without stopping the frame.
- **Views.** Rounded rectangles, hexagons, triangles, lines, `PathView` (polylines and Bézier curves with
  dashes, arrowheads and stroke hit testing), `TextView`, `ImageView`, `ButtonView`, `CachedView`,
  `ZoomLevelView`, `LevelOfDetailView`, `AsyncView`, and layouts (`LinearLayout`, `HorizontalLayout`, `VerticalLayout`, `ViewContainer`).
- **Text.** Wrapping with `Intl.Segmenter`, long-word breaking, right-to-left text, `maxLines` with an
  ellipsis, and a new layout when a web font finishes loading.
- **Many shapes.** `ShapeBatch` keeps hundreds of thousands of shapes in typed arrays, draws and hit-tests
  through a spatial grid, and updates one item at a time.
- **Labels.** `LabelPlacer` and `placeLabels` place labels by priority where they have room, off other
  items' marks.
- **Input and camera.** Pointer Events with capture (mouse, touch, pen), pinch, wheel and keyboard zoom and
  pan, kinetic panning, double-click zoom, `fitBounds`, `flyTo` and zoom limits through `attachZoomPan`.
- **Animation.** `tween` for numbers, points, colours and anything with `lerp`, with easing functions;
  reduced motion is respected.
- **Export and diagnostics.** `scene.toBlob` / `toDataURL` at any scale, `scene.onFrame` and
  `FrameStatsMonitor`.
- **Entry points.** `@tioniq/sceniq`, `@tioniq/sceniq/svg` (SVG parsing and drawing) and
  `@tioniq/sceniq/react` (`useScene`, `<SceneCanvas>`); ESM and CommonJS with types, tree-shakeable.

[0.2.2]: https://github.com/tioniq/sceniq/releases/tag/v0.2.2
[0.2.1]: https://github.com/tioniq/sceniq/releases/tag/v0.2.1
[0.2.0]: https://github.com/tioniq/sceniq/releases/tag/v0.2.0
[0.1.3]: https://github.com/tioniq/sceniq/releases/tag/v0.1.3
[0.1.2]: https://github.com/tioniq/sceniq/releases/tag/v0.1.2
[0.1.1]: https://github.com/tioniq/sceniq/releases/tag/v0.1.1
[0.1.0]: https://github.com/tioniq/sceniq/releases/tag/v0.1.0
