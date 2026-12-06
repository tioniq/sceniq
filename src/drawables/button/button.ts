import { createConstVar, createDelegateVar, isVariableOf, type Var, type VarOrVal } from "@tioniq/eventiq"
import { Color } from "../../color/color"
import type { DrawableContent } from "../../drawable"
import { Size } from "../../geo/size"
import { RectBounds } from "../../graphics/rect-bounds"
import { Layout, type Padding } from "../../layouts/layout"
import { ViewBox } from "../../layouts/view-box"
import { type DrawState, View, type ViewOptions } from "../../view"
import { type RectRadius, RoundedRectangleView } from "../rect/rounded-rectangle"

export interface ButtonViewOptions
  extends Pick<ViewOptions, "visible" | "enabled" | "onClick" | "location" | "viewBox" | "size" | "alpha"> {
  /** What the button shows: a view, or a plain drawable with a size. */
  readonly content: View | DrawableContent
  readonly padding?: Padding
  /** Background while idle. Default transparent. */
  readonly color?: VarOrVal<string | Color>
  /** Background while hovered. Default a faint black wash, `rgba(0, 0, 0, 0.06)`. */
  readonly hoverColor?: VarOrVal<string | Color>
  /** Background while pressed. Default `rgba(0, 0, 0, 0.12)`. */
  readonly pressedColor?: VarOrVal<string | Color>
  /** Corner radius of the background. Default 4. */
  readonly radius?: VarOrVal<RectRadius>
  /** Cursor while hovered. Default `"pointer"`. */
  readonly cursor?: VarOrVal<string | null>
}

/**
 * A clickable view: its content on a rounded background that changes colour when hovered and
 * pressed. Listen with `onClick`.
 */
export class ButtonView extends Layout {
  constructor(options: ButtonViewOptions) {
    const fillColor = createDelegateVar<string | null>(null)
    const background = new RoundedRectangleView({
      viewBox: ViewBox.max,
      radius: options.radius ?? 4,
      fillColor: fillColor,
    })
    const content = options.content instanceof View ? options.content : new DrawableContentView(options.content)
    super({
      hoverCursor: options.cursor ?? "pointer",
      location: options.location,
      visible: options.visible,
      enabled: options.enabled,
      alpha: options.alpha,
      viewBox: options.viewBox,
      size: options.size,
      onClick: options.onClick,
      background: background,
      clickable: true,
      interceptMotionEvents: true,
      verticalAlign: "center",
      children: [
        new Layout({
          padding: options.padding,
          children: [content],
        }),
      ],
    })
    const idle = toVar(options.color ?? Color.transparent)
    const hover = toVar(options.hoverColor ?? "rgba(0, 0, 0, 0.06)")
    const pressed = toVar(options.pressedColor ?? "rgba(0, 0, 0, 0.12)")
    fillColor.setSource(
      this.pressed
        .with(this.hovered)
        .switchMap(([isPressed, isHovered]) => (isPressed ? pressed : isHovered ? hover : idle))
        .map(colorToString),
    )
  }
}

function toVar(value: VarOrVal<string | Color>): Var<string | Color> {
  return isVariableOf<string | Color>(value) ? value : createConstVar(value)
}

function colorToString(color: string | Color): string {
  return color instanceof Color ? color.toHexString() : color
}

/** A {@link DrawableContent} as a view sized by the content. */
class DrawableContentView extends View {
  private readonly _content: DrawableContent

  constructor(content: DrawableContent) {
    super()
    this._content = content
    this.registerEvent(content.onChanged)
  }

  protected override doGetDrawBounds(measuredBox: ViewBox): RectBounds {
    return RectBounds.fromSize(measuredBox.getRealSize(this._content.size ?? Size.zero))
  }

  protected override doDraw(context: CanvasRenderingContext2D, _state: DrawState): void {
    this._content.draw(context)
  }
}
