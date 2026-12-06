/**
 * An easing: maps linear progress from 0 to 1 to eased progress. Overshooting easings may leave the
 * range on the way. The usual ones are in {@link animationInterpolators}.
 */
export abstract class AnimationInterpolator {
  abstract interpolate(progress: number): number
}

export class LinearInterpolator extends AnimationInterpolator {
  interpolate(progress: number): number {
    return progress
  }
}

export class EaseInInterpolator extends AnimationInterpolator {
  interpolate(progress: number): number {
    return progress * progress
  }
}

export class EaseOutInterpolator extends AnimationInterpolator {
  interpolate(progress: number): number {
    return Math.sqrt(progress)
  }
}

export class EaseInOutInterpolator extends AnimationInterpolator {
  interpolate(progress: number): number {
    return 0.5 - Math.cos(progress * Math.PI) / 2
  }
}

export class BounceInterpolator extends AnimationInterpolator {
  interpolate(t: number): number {
    if (t < 1 / 2.75) {
      return 7.5625 * t * t
    }
    if (t < 2 / 2.75) {
      t -= 1.5 / 2.75
      return 7.5625 * t * t + 0.75
    }
    if (t < 2.5 / 2.75) {
      t -= 2.25 / 2.75
      return 7.5625 * t * t + 0.9375
    }
    t -= 2.625 / 2.75
    return 7.5625 * t * t + 0.984375
  }
}

export class OvershootInterpolator extends AnimationInterpolator {
  private readonly _tension: number

  constructor(tension: number) {
    super()
    this._tension = tension
  }

  interpolate(progress: number): number {
    progress -= 1
    return progress * progress * ((this._tension + 1) * progress + this._tension) + 1
  }
}

/** Ready-made easings for {@link tween}, camera animations and {@link FrameScheduler.animate}. */
export const animationInterpolators: {
  linear: LinearInterpolator
  easeIn: EaseInInterpolator
  easeOut: EaseOutInterpolator
  easeInOut: EaseInOutInterpolator
  bounce: BounceInterpolator
  overshoot: OvershootInterpolator
} = {
  linear: new LinearInterpolator(),
  easeIn: new EaseInInterpolator(),
  easeOut: new EaseOutInterpolator(),
  easeInOut: new EaseInOutInterpolator(),
  bounce: new BounceInterpolator(),
  overshoot: new OvershootInterpolator(1.70158),
}
