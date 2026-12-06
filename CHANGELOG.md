# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[0.1.0]: https://github.com/tioniq/sceniq/releases/tag/v0.1.0
