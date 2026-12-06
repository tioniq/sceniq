import { LinearLayout, type LinearLayoutOptions } from "./linear-layout"

export type VerticalLayoutOptions = Omit<LinearLayoutOptions, "orientation">

/** A {@link LinearLayout} that lays its children out in a column. */
export class VerticalLayout extends LinearLayout {
  constructor(options?: VerticalLayoutOptions) {
    super({ ...options, orientation: "vertical" })
  }
}
