import { type Align, calcBoxSizes, isAnyChildVisible, Layout, type LayoutOptions } from "./layout"
import type { IVary, VarOrVal } from "@tioniq/eventiq"
import { Point } from "../geo/point"
import { Size } from "../geo/size"
import { RectBounds } from "../graphics/rect-bounds"
import { LayoutContext } from "./layout-context"
import { type DrawState, DrawStateImpl } from "../view"
import type { ViewBox } from "./view-box"
import { getMeasureContext } from "../utils/dom"

/** Stands in for a drawing context where none exists (outside a browser): linear layouts only read its canvas size. */
const NO_CONTEXT = { canvas: { width: 0, height: 0 } }

export type LinearLayoutOrientation = "vertical" | "horizontal"

export interface LinearLayoutOptions extends LayoutOptions {
  gap?: VarOrVal<number>
  orientation?: LinearLayoutOrientation
  reverseDrawOrder?: boolean
}

/**
 * Lays its children out in a column (`orientation: "vertical"`, the default) or a row, `gap` apart.
 * Children with a `"max"` size on the main axis share the space left by the others; `verticalAlign`
 * and `horizontalAlign` place the children on the cross axis and the whole run on the main axis.
 *
 * ```ts
 * new LinearLayout({
 *   orientation: "horizontal",
 *   gap: 8,
 *   verticalAlign: "center",
 *   children: [icon, new TextView({ text: "Settings" })],
 * })
 * ```
 */
export class LinearLayout extends Layout {
  private readonly _gap: IVary<number>
  private readonly _orientation: LinearLayoutOrientation
  private readonly _reverseDrawOrder: boolean

  constructor(options?: LinearLayoutOptions) {
    super(options)
    this._gap = this.createVary(options?.gap ?? 0)
    this._orientation = options?.orientation ?? "vertical"
    this._reverseDrawOrder = options?.reverseDrawOrder ?? false
  }

  get orientation(): LinearLayoutOrientation {
    return this._orientation
  }

  get reverseDrawOrder(): boolean {
    return this._reverseDrawOrder
  }

  getDrawState(context: LayoutContext): DrawState | null {
    if (!this.visible.value) {
      return null
    }
    const measuredBox = this.viewBox.value.constrainBy(context.viewBox)
    const children = this._children
    if (children.length === 0 && this._background == null) {
      return new DrawStateImpl(
        this,
        context.offset.add(this.location.value),
        RectBounds.fromSize(measuredBox.getRealSize(Size.zero)),
        measuredBox,
        false,
        context.screenBounds
      )
    }
    const gap = this._gap.value
    const verticalAlign = this._verticalAlign.value
    const horizontalAlign = this._horizontalAlign.value
    const padding = this._padding.copy()
    const boxForChildren = measuredBox.cut(padding.horizontal, padding.vertical)
    const paddingOffset = new Point(padding.left, padding.top)
    const isVertical = this._orientation === "vertical"

    // Main-axis size on measuredBox: "min" | "max" | number
    const mainAxisSize = isVertical ? measuredBox.height : measuredBox.width
    const mainAxisMax = isVertical ? measuredBox.maxHeight : measuredBox.maxWidth
    const mainAxisPadding = isVertical ? padding.vertical : padding.horizontal

    if (mainAxisSize !== "min") {
      const wantedMain = (mainAxisSize === "max" ? mainAxisMax : mainAxisSize) - mainAxisPadding
      const maxAllowedMain = mainAxisMax - mainAxisPadding
      let mainSum = 0
      let crossMax = 0
      let maxCount = 0
      let maxMinMainSum = 0
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i]
        if (!child.visible.value) {
          continue
        }
        const childBox = child.viewBox.value
        const childMain = isVertical ? childBox.height : childBox.width
        const childMinMain = isVertical ? childBox.minHeight : childBox.minWidth
        if (childMain === "max") {
          maxCount++
          maxMinMainSum += childMinMain
        } else if (childMain === "min") {
          const childOffset = isVertical
            ? paddingOffset.shift(0, mainSum + maxMinMainSum)
            : paddingOffset.shift(mainSum + maxMinMainSum, 0)
          const childGlobalOffset = context.offset.add(childOffset).add(this.location.value)
          const childLayoutContext = new LayoutContext(
            context.context,
            boxForChildren,
            childGlobalOffset,
            context.screenBounds
          )

          const childBounds = child.getDrawState(childLayoutContext)
          if (!childBounds) {
            continue
          }
          const size = childBounds.localBounds.size
          if (isVertical) {
            crossMax = Math.max(crossMax, size.width)
            mainSum += size.height
          } else {
            mainSum += size.width
            crossMax = Math.max(size.height, crossMax)
          }
        } else {
          if (isVertical) {
            crossMax = Math.max(crossMax, childBox.getRealWidth(0))
            mainSum += childBox.height as number
          } else {
            mainSum += childBox.width as number
            crossMax = Math.max(childBox.getRealHeight(0), crossMax)
          }
        }
        mainSum += gap
      }
      mainSum += gap * Math.max(0, maxCount - 1)
      if (maxCount > 0 && maxMinMainSum + mainSum <= wantedMain) {
        const availableSpaceForMax = maxAllowedMain - mainSum
        const spacePerMax = availableSpaceForMax / maxCount
        let contentWidth = 0
        let contentHeight = 0
        const childrenState: DrawState[] = []
        const childrenOffsets: Point[] = []
        for (let i = children.length - 1; i >= 0; i--) {
          const child = children[i]
          if (!child.visible.value) {
            continue
          }
          const childBoxMain = isVertical ? child.viewBox.value.height : child.viewBox.value.width
          const baseCut = isVertical
            ? boxForChildren.cut(0, contentHeight)
            : boxForChildren.cut(contentWidth, 0)
          const childBoxConstraints =
            childBoxMain === "max"
              ? baseCut.with(
                  isVertical
                    ? { minHeight: 0, height: spacePerMax, maxHeight: spacePerMax }
                    : { minWidth: 0, width: spacePerMax, maxWidth: spacePerMax }
                )
              : baseCut
          const childOffset = isVertical
            ? paddingOffset.shift(0, contentHeight)
            : paddingOffset.shift(contentWidth, 0)
          const childGlobalOffset = context.offset.add(childOffset).add(this.location.value)
          const childLayoutContext = new LayoutContext(
            context.context,
            childBoxConstraints,
            childGlobalOffset,
            context.screenBounds
          )
          const childDrawState = child.getDrawState(childLayoutContext)
          if (!childDrawState) {
            continue
          }
          childrenState.push(childDrawState)
          childrenOffsets.push(childOffset)
          const size = childDrawState.localBounds.size
          if (isVertical) {
            contentWidth = Math.max(contentWidth, size.width)
            contentHeight += size.height + gap
          } else {
            contentWidth += size.width + gap
            contentHeight = Math.max(size.height, contentHeight)
          }
        }
        if (isVertical) {
          if (contentHeight > 0) {
            contentHeight -= gap
          }
        } else {
          if (contentWidth > 0) {
            contentWidth -= gap
          }
        }
        const { fullBoxSize, contentBoxSize } = calcBoxSizes(
          measuredBox,
          horizontalAlign,
          verticalAlign,
          padding,
          contentWidth,
          contentHeight
        )
        if (this._reverseDrawOrder) {
          childrenState.reverse()
          childrenOffsets.reverse()
        }
        this.addBackgroundChildState(contentBoxSize, context, paddingOffset, childrenState, childrenOffsets)
        if (isVertical) {
          alignCrossHorizontally(horizontalAlign, childrenState, childrenOffsets, contentBoxSize)
        } else {
          alignCrossVertically(verticalAlign, childrenState, childrenOffsets, contentBoxSize)
        }
        const visibleInScreen = isAnyChildVisible(childrenState)
        return new DrawStateImpl(
          this,
          context.offset.add(this.location.value),
          RectBounds.fromSize(fullBoxSize),
          measuredBox,
          visibleInScreen,
          context.screenBounds,
          childrenState,
          childrenOffsets
        )
      }
    }
    let contentWidth = 0
    let contentHeight = 0
    const childrenState: DrawState[] = []
    const childrenOffsets: Point[] = []
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]
      const childBoxConstraints = isVertical
        ? boxForChildren.cut(0, contentHeight)
        : boxForChildren.cut(contentWidth, 0)
      const childOffset = isVertical
        ? paddingOffset.shift(0, contentHeight)
        : paddingOffset.shift(contentWidth, 0)
      const childGlobalOffset = context.offset.add(childOffset).add(this.location.value)
      const childLayoutContext = new LayoutContext(
        context.context,
        childBoxConstraints,
        childGlobalOffset,
        context.screenBounds
      )
      const childDrawState = child.getDrawState(childLayoutContext)
      if (!childDrawState) {
        continue
      }
      childrenState.push(childDrawState)
      childrenOffsets.push(childOffset)
      const childSize = childDrawState.localBounds.size
      if (isVertical) {
        contentWidth = Math.max(contentWidth, childSize.width)
        contentHeight += childSize.height + gap
      } else {
        contentWidth += childSize.width + gap
        contentHeight = Math.max(childSize.height, contentHeight)
      }
    }
    if (isVertical) {
      if (contentHeight > 0) {
        contentHeight -= gap
      }
    } else {
      if (contentWidth > 0) {
        contentWidth -= gap
      }
    }
    const { fullBoxSize, contentBoxSize } = calcBoxSizes(
      measuredBox,
      horizontalAlign,
      verticalAlign,
      padding,
      contentWidth,
      contentHeight
    )
    if (this._reverseDrawOrder) {
      childrenState.reverse()
      childrenOffsets.reverse()
    }
    this.addBackgroundChildState(contentBoxSize, context, paddingOffset, childrenState, childrenOffsets)
    if (isVertical) {
      alignCrossHorizontally(horizontalAlign, childrenState, childrenOffsets, contentBoxSize)
      alignMainVertically(verticalAlign, childrenState, childrenOffsets, contentBoxSize, contentHeight)
    } else {
      alignMainHorizontally(horizontalAlign, childrenState, childrenOffsets, contentBoxSize, contentWidth)
      alignCrossVertically(verticalAlign, childrenState, childrenOffsets, contentBoxSize)
    }
    const visibleInScreen = isAnyChildVisible(childrenState)
    return new DrawStateImpl(
      this,
      context.offset.add(this.location.value),
      RectBounds.fromSize(fullBoxSize),
      measuredBox,
      visibleInScreen,
      context.screenBounds,
      childrenState,
      childrenOffsets
    )
  }

  /** Lays the children out in `measuredBox` to measure: the size {@link getDrawState} would give. */
  protected doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    const context = (getMeasureContext() ?? NO_CONTEXT) as CanvasRenderingContext2D
    const state = this.getDrawState(new LayoutContext(context, measuredBox, Point.zero, RectBounds.zero))
    return state ? RectBounds.fromSize(state.localBounds.size) : RectBounds.zero
  }
}

// Cross-axis alignment for vertical orientation: align children horizontally per-child.
function alignCrossHorizontally(
  horizontalAlign: Align,
  childrenState: DrawState[],
  childrenOffsets: Point[],
  contentBoxSize: Size
) {
  if (horizontalAlign === "start") {
    return
  }
  if (horizontalAlign === "center") {
    const contentBoxWidthHalf = contentBoxSize.width / 2
    for (let i = 0; i < childrenState.length; i++) {
      const childState = childrenState[i]
      const requiredXOffset = contentBoxWidthHalf - childState.localBounds.width / 2
      if (requiredXOffset === 0) {
        continue
      }
      childrenOffsets[i] = childrenOffsets[i].shift(requiredXOffset, 0)
      childrenState[i] = childState.shiftGlobal(new Point(requiredXOffset, 0))
    }
    return
  }
  if (horizontalAlign !== "end") {
    return
  }
  for (let i = 0; i < childrenState.length; i++) {
    const childState = childrenState[i]
    const requiredXOffset = contentBoxSize.width - childState.localBounds.width
    if (requiredXOffset === 0) {
      continue
    }
    childrenOffsets[i] = childrenOffsets[i].shift(requiredXOffset, 0)
    childrenState[i] = childState.shiftGlobal(new Point(requiredXOffset, 0))
  }
}

// Main-axis alignment for vertical orientation: shift the whole content block vertically.
function alignMainVertically(
  verticalAlign: Align,
  childrenState: DrawState[],
  childrenOffsets: Point[],
  contentBoxSize: Size,
  contentHeight: number
) {
  if (verticalAlign === "start") {
    return
  }
  let requiredYOffset: number
  if (verticalAlign === "center") {
    requiredYOffset = contentBoxSize.height / 2 - contentHeight / 2
  } else if (verticalAlign === "end") {
    requiredYOffset = contentBoxSize.height - contentHeight
  } else {
    return
  }
  for (let i = 0; i < childrenState.length; i++) {
    childrenOffsets[i] = childrenOffsets[i].shift(0, requiredYOffset)
    childrenState[i] = childrenState[i].shiftGlobal(new Point(0, requiredYOffset))
  }
}

// Main-axis alignment for horizontal orientation: shift the whole content block horizontally.
function alignMainHorizontally(
  horizontalAlign: Align,
  childrenState: DrawState[],
  childrenOffsets: Point[],
  contentBoxSize: Size,
  contentWidth: number
) {
  if (horizontalAlign === "start") {
    return
  }
  let requiredXOffset: number
  if (horizontalAlign === "center") {
    requiredXOffset = contentBoxSize.width / 2 - contentWidth / 2
  } else if (horizontalAlign === "end") {
    requiredXOffset = contentBoxSize.width - contentWidth
  } else {
    return
  }
  for (let i = 0; i < childrenState.length; i++) {
    childrenOffsets[i] = childrenOffsets[i].shift(requiredXOffset, 0)
    childrenState[i] = childrenState[i].shiftGlobal(new Point(requiredXOffset, 0))
  }
}

// Cross-axis alignment for horizontal orientation: align children vertically per-child.
function alignCrossVertically(
  verticalAlign: Align,
  childrenState: DrawState[],
  childrenOffsets: Point[],
  contentBoxSize: Size
) {
  if (verticalAlign === "start") {
    return
  }
  if (verticalAlign === "center") {
    const contentBoxHeightHalf = contentBoxSize.height / 2
    for (let i = 0; i < childrenState.length; i++) {
      const childState = childrenState[i]
      const requiredYOffset = contentBoxHeightHalf - childState.localBounds.height / 2
      if (requiredYOffset === 0) {
        continue
      }
      childrenOffsets[i] = childrenOffsets[i].shift(0, requiredYOffset)
      childrenState[i] = childState.shiftGlobal(new Point(0, requiredYOffset))
    }
    return
  }
  if (verticalAlign !== "end") {
    return
  }
  for (let i = 0; i < childrenState.length; i++) {
    const childState = childrenState[i]
    const requiredYOffset = contentBoxSize.height - childState.localBounds.height
    if (requiredYOffset === 0) {
      continue
    }
    childrenOffsets[i] = childrenOffsets[i].shift(0, requiredYOffset)
    childrenState[i] = childState.shiftGlobal(new Point(0, requiredYOffset))
  }
}
