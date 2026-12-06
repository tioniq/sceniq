let depth = 0

/**
 * Whether a layer is laying out or drawing right now. A view's `hovered` and `pressed` read at such a
 * time are something its picture depends on, so from then on their changes repaint its layer.
 */
export function isPainting(): boolean {
  return depth > 0
}

/** Starts a stretch of layout or drawing; pair with {@link endPaint}. */
export function beginPaint(): void {
  depth++
}

export function endPaint(): void {
  depth--
}
