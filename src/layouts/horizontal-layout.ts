import { LinearLayout, type LinearLayoutOptions } from "./linear-layout"

export type HorizontalLayoutOptions = Omit<LinearLayoutOptions, "orientation">

/** A {@link LinearLayout} that lays its children out in a row. */
export class HorizontalLayout extends LinearLayout {
  constructor(options?: HorizontalLayoutOptions) {
    super({ ...options, orientation: "horizontal" })
  }
}
