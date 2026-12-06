/**
 * Whether the user asked the system for less motion (`prefers-reduced-motion: reduce`). Tweens and
 * camera animations then jump to their end instead of moving, unless told to ignore it.
 */
export function prefersReducedMotion(): boolean {
  const matchMedia = globalThis.matchMedia
  if (typeof matchMedia !== "function") {
    return false
  }
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches
  } catch {
    return false
  }
}

/** `duration`, or 0 when the user prefers reduced motion and the caller respects it. */
export function motionDuration(duration: number, ignoreReducedMotion: boolean | undefined): number {
  return !ignoreReducedMotion && duration > 0 && prefersReducedMotion() ? 0 : duration
}
