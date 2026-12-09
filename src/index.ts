// Core: the scene graph and the frame loop
export {
  Scene,
  type SceneOptions,
  type SurfaceCreateOptions,
  type SceneExportOptions,
  type FrameInfo,
  type FrameSurfaceInfo,
  type FrameLayerInfo,
} from "./scene"
export { FrameStatsMonitor, type FrameStats, type FrameStatsOptions } from "./diagnostics/frame-stats"
export { Surface, type SurfaceOptions, type CreateLayerOptions } from "./surface"
export { Layer, type LayerBitmapMode, type LayerOptions } from "./layer"
export { relayoutAllViews } from "./layout-epoch"
export { FrameScheduler, defaultScheduler, type FrameSchedulerOptions } from "./update/scheduler"
export { TimeSlicedQueue, type TimeSlicedQueueOptions } from "./update/time-sliced-queue"
export { LiveObject } from "./live-object"

// Camera and controls
export {
  Camera,
  type CameraOptions,
  type CameraAnimationOptions,
  type CameraZoomAnimationOptions,
  type CameraPadding,
  type FitBoundsOptions,
  type ZoomData,
  type ZoomInterceptor,
  type PanData,
  type PanInterceptor,
  createMinMaxZoomInterceptor,
  createBoundsPanInterceptor,
} from "./camera"
export { attachZoomPan, type ZoomPanOptions, type WheelAction } from "./zoom-pan"
export {
  attachRangeZoom,
  clampRange,
  type Range,
  type RangeLimits,
  type RangeZoom,
  type RangeZoomOptions,
  type RangeZoomByOptions,
} from "./range-zoom"

// Input
export {
  PointerObserver,
  type PointerObserverOptions,
  type PointerObserveEvent,
  type PointerKind,
  type WheelObserveEvent,
  type AddExternalElementOptions,
} from "./input/pointer-observer"
export {
  createPointerActionEvent,
  type PointerActionEvent,
  type PointerActionEventType,
  type PointerActionTarget,
} from "./input/pointer-action-event"
export { KeyboardObserver, type KeyboardObserveEvent } from "./input/keyboard-observer"
export {
  pinchStep,
  wheelZoomFactor,
  wheelDeltaPixels,
  isTrackpadPinch,
  type PinchStep,
  type WheelZoomOptions,
} from "./input/gestures"

// Views and drawables
export {
  View,
  type ViewOptions,
  type ViewClickEvent,
  type HitTestContext,
  type DrawState,
  updateOptions,
  retargetDrawState,
  inverseRotateScale,
} from "./view"
export { Drawable, DrawableContent, type ShouldDrawContext } from "./drawable"
export { TextView, type TextViewOptions, type TextAlignment, type TextDirection } from "./drawables/text/text"
export type {
  TextFont,
  TextFontOptions,
  FontStyle,
  FontWeight,
  FontSize,
  FontLineHeight,
  FontFamily,
} from "./drawables/text/font"
export {
  wrapText,
  truncateText,
  splitGraphemes,
  type TextLine,
  type WrapTextOptions,
  type WrappedText,
  type MeasureText,
} from "./drawables/text/text-wrap"
export {
  ImageView,
  ImageFetchError,
  isUrlRejection,
  type ImageViewOptions,
  type ImageContent,
  type DrawableImage,
  type ImageFallbacks,
  type ImageFit,
  type ImageFetcher,
} from "./drawables/image"
export { type ImageSource, isImageSource, staticImageSource } from "./drawables/image-source"
export { SharedLoads } from "./drawables/shared-loads"
export {
  RoundedRectangleView,
  getRadius,
  insideRoundedRect,
  type RoundedRectangleDrawableOptions,
  type RectRadius,
  type RectRadiusCorners,
  type StrokeAlignment,
} from "./drawables/rect/rounded-rectangle"
export { StrokeRectangleView, type StrokeRectangleViewOptions } from "./drawables/rect/stroke-rectangle"
export { LineView, type LineViewOptions } from "./drawables/shape/line"
export { PathView, CurveView, type PathViewOptions, type CurveViewOptions, type ArrowHead } from "./drawables/shape/path"
export { HexagonView, type HexagonViewOptions } from "./drawables/shape/hexagon"
export { TriangleView, type TriangleViewOptions, type TriangleDirection } from "./drawables/shape/triangle"
export { ArrowView, type ArrowViewOptions } from "./drawables/arrow"
export { ButtonView, type ButtonViewOptions } from "./drawables/button/button"
export { BackgroundBlur, type BackgroundBlurOptions } from "./drawables/blur/background-blur"
export { AsyncView, type AsyncViewOptions } from "./async/async-view"
export { BlurredView, type BlurredViewOptions } from "./blurred-view"
export { CachedView, type CachedViewOptions, cacheScaleFor } from "./cached-view"
export { ViewportCache, type ViewportCacheOptions, type ViewportPaint } from "./viewport-cache"
export {
  LevelOfDetailView,
  LevelOfDetailRegistry,
  defaultLevelOfDetailRegistry,
  type LevelOfDetailViewOptions,
  type DetailedView,
} from "./level-of-detail-view"
export { ZoomLevelView, type ZoomLevelViewOptions, shareZoomLevels, type ZoomLevels } from "./zoom-level-view"
export { drawArrow } from "./arrow"
export { drawLine } from "./line"

// Layout
export {
  Layout,
  type LayoutOptions,
  type Align,
  type Padding,
  type IndentOptions,
  type SymmetricIndent,
} from "./layouts/layout"
export { LinearLayout, type LinearLayoutOptions, type LinearLayoutOrientation } from "./layouts/linear-layout"
export { HorizontalLayout, type HorizontalLayoutOptions } from "./layouts/horizontal-layout"
export { VerticalLayout, type VerticalLayoutOptions } from "./layouts/vertical-layout"
export { Container, type ContainerOptions } from "./layouts/container"
export { ViewContainer, type ViewContainerOptions } from "./layouts/view-container"
export { ViewBox, type ViewSize } from "./layouts/view-box"
export { LayoutContext } from "./layouts/layout-context"
export type { Indent } from "./indent/indent"

// Geometry and colour
export { Point } from "./geo/point"
export { Size, type SizeLike } from "./geo/size"
export { Line } from "./geo/line"
export {
  type PathCommand,
  polylinePath,
  quadraticPath,
  cubicPath,
  tracePath,
  flattenPath,
  quadraticPoint,
  cubicPoint,
  distanceToSegment,
  distanceToPolylines,
  polylinesBounds,
  pathStart,
  pathEnd,
} from "./geo/path"
export { parsePathData } from "./geo/path-data"
export { RectBounds } from "./graphics/rect-bounds"
export { Color } from "./color/color"
export {
  resolveCssColor,
  readCssColor,
  createThemeVar,
  createCssColorVar,
  type CssColorOptions,
  type ThemeVarOptions,
} from "./color/css-color"
export { getAverageColor, getDominantColor, getColors } from "./utils/color"
export { clamp } from "./utils/math"

// Animation
export {
  AnimationInterpolator,
  LinearInterpolator,
  EaseInInterpolator,
  EaseOutInterpolator,
  EaseInOutInterpolator,
  BounceInterpolator,
  OvershootInterpolator,
  animationInterpolators,
} from "./animation/interpolator"
export {
  tween,
  lerpNumber,
  lerpPoint,
  lerpColor,
  type Tween,
  type TweenOptions,
  type TweenTarget,
  type Easing,
} from "./animation/tween"
export { prefersReducedMotion } from "./animation/reduced-motion"
export { chase, type Chase, type ChaseOptions, type ChaseMode, type ChaseVector } from "./animation/chase"

// Many small objects
export {
  ShapeBatch,
  shapeKinds,
  type ShapeKind,
  type ShapeStyle,
  type ShapeRecord,
  type ShapeArrays,
  type ShapeBatchOptions,
  type ShapeBatchLevelOfDetail,
  type ShapeBatchLabelOptions,
  type ShapeBatchItem,
  type ShapeBatchItemEvent,
  type ShapeBatchDrawStats,
  type ShapeBatchHighlightOptions,
} from "./batch/shape-batch"

// Labels
export {
  LabelPlacer,
  placeLabels,
  type LabelTier,
  type LabelPlacement,
  type LabelBox,
  type LabelObstacle,
  type LabelCandidate,
  type PlaceLabelsOptions,
  type PlacedLabel,
} from "./labels/place-labels"
