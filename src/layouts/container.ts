import { Layout, type LayoutOptions } from "./layout"
import type { View } from "../view"

export interface ContainerOptions extends LayoutOptions {
  child: View
}

/**
 * A {@link Layout} around one `child`, often to give it a `background`: the background covers the
 * child, so give the child its own padding to have the background reach beyond its content.
 */
export class Container extends Layout {
  constructor(options?: ContainerOptions) {
    super(options)
    if (options?.child) {
      this.addChild(options.child)
    }
  }
}
