# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[0.1.1]: https://github.com/tioniq/sceniq/releases/tag/v0.1.1
[0.1.0]: https://github.com/tioniq/sceniq/releases/tag/v0.1.0
