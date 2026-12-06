import { addEventListener, DisposableAction, type Disposiq } from "@tioniq/disposiq"
import { EventDispatcher, type EventObserver } from "@tioniq/eventiq"

let epoch = 0
const relayout = /* @__PURE__ */ new EventDispatcher<number>()

/**
 * Bumped whenever cached layouts and text measurements may be wrong for a reason no view reports,
 * such as a font finishing loading: text measured with a fallback font changes size once the real
 * font arrives. Layers lay every view out again and repaint, and text views measure again.
 *
 * It is one counter for the page, like the fonts it tracks (`document.fonts` belongs to the
 * document, not to a scene); bumping it costs one extra layout and paint, never a wrong one.
 */
export function layoutEpoch(): number {
  return epoch
}

/** Raised with the new epoch by {@link relayoutAllViews}. Every {@link Scene} answers it with a redraw. */
export const onRelayout: EventObserver<number> = relayout

/**
 * Lays every view out again and repaints every layer on the next frame, and makes text views measure
 * again. Every {@link Scene} calls it when the document finishes loading fonts; call it yourself after
 * changing anything else layouts depend on without a variable.
 */
export function relayoutAllViews(): void {
  epoch++
  relayout.dispatch(epoch)
}

let fontWatchers = 0
let fontSubscription: Disposiq | null = null

/**
 * Calls {@link relayoutAllViews} whenever the document finishes loading fonts, until disposed. One
 * listener serves every caller, so a page of scenes relays out once per font load.
 */
export function watchFontLoading(): Disposiq {
  const fonts = globalThis.document?.fonts
  if (!fonts || typeof fonts.addEventListener !== "function") {
    return new DisposableAction(() => {})
  }
  if (fontWatchers++ === 0) {
    fontSubscription = addEventListener(fonts, "loadingdone", relayoutAllViews)
  }
  return new DisposableAction(() => {
    if (--fontWatchers === 0) {
      fontSubscription?.dispose()
      fontSubscription = null
    }
  })
}
