import { Point } from "../geo/point"

/** How two pointers moved between two moments, as a zoom about a point plus a pan. */
export interface PinchStep {
  /** The factor the distance between the pointers changed by. 1 when it did not, or cannot be told. */
  readonly scale: number
  /** The midpoint of the pointers before the step: the point that stays put while zooming. */
  readonly anchor: Point
  /** How far the midpoint moved. */
  readonly translation: Point
}

/**
 * The zoom and pan that carry the pair of points `(fromA, fromB)` onto `(toA, toB)`: zooming by
 * `scale` about `anchor`, then panning by `translation`, keeps the content under both pointers.
 * All points are in the same (screen) coordinates.
 */
export function pinchStep(fromA: Point, fromB: Point, toA: Point, toB: Point): PinchStep {
  const fromDistance = fromA.distance(fromB)
  const toDistance = toA.distance(toB)
  const anchor = new Point((fromA.x + fromB.x) / 2, (fromA.y + fromB.y) / 2)
  const target = new Point((toA.x + toB.x) / 2, (toA.y + toB.y) / 2)
  const scale = fromDistance > 0 && toDistance > 0 ? toDistance / fromDistance : 1
  return { scale, anchor, translation: target.subtract(anchor) }
}

export interface WheelZoomOptions {
  /** Zoom per pixel of wheel delta, as a power of two: the zoom is `2^(-deltaY * speed)`. Default 0.002. */
  readonly speed?: number
  /**
   * The multiplier applied to trackpad pinches. Browsers report a pinch as a Ctrl+wheel with small,
   * fractional pixel deltas, much smaller than a mouse wheel's notches. Default 10.
   */
  readonly pinchBoost?: number
}

/** Pixels per line and per page of `WheelEvent.deltaMode` 1 and 2. */
const LINE_HEIGHT = 16
const PAGE_HEIGHT = 800

/** A wheel delta in pixels, whatever its `deltaMode`. */
export function wheelDeltaPixels(delta: number, deltaMode: number): number {
  return deltaMode === 1 ? delta * LINE_HEIGHT : deltaMode === 2 ? delta * PAGE_HEIGHT : delta
}

/**
 * Whether a wheel event looks like a trackpad pinch: Ctrl held, pixel deltas, and a fractional
 * delta, which a mouse wheel does not produce.
 */
export function isTrackpadPinch(event: { ctrlKey: boolean; deltaMode: number; delta: Point }): boolean {
  return event.ctrlKey && event.deltaMode === 0 && !Number.isInteger(event.delta.y)
}

/** The zoom factor for a wheel event: above 1 zooms in (wheel up), below 1 zooms out. */
export function wheelZoomFactor(
  event: { ctrlKey: boolean; deltaMode: number; delta: Point },
  options?: WheelZoomOptions,
): number {
  const speed = options?.speed ?? 0.002
  let pixels = wheelDeltaPixels(event.delta.y, event.deltaMode)
  if (isTrackpadPinch(event)) {
    pixels *= options?.pinchBoost ?? 10
  }
  return 2 ** (-pixels * speed)
}
