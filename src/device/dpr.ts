import { addEventListener, DisposableContainer, type Disposiq } from "@tioniq/disposiq"
import { createVar, type Var } from "@tioniq/eventiq"

/** The device pixel ratio as a variable that follows changes (moving to another screen, browser zoom). */
export function createDprVar(): { variable: Var<number>; changeSubscription: Disposiq } {
  const subscription = new DisposableContainer()
  const variable = createVar(globalThis.devicePixelRatio || 1)
  const updatePixelRatio = () => {
    const ratio = globalThis.devicePixelRatio || 1
    if (typeof globalThis.matchMedia === "function") {
      const media = globalThis.matchMedia(`(resolution: ${ratio}dppx)`)
      subscription.set(addEventListener(media, "change", updatePixelRatio))
    }
    variable.value = ratio
  }

  updatePixelRatio()
  return {
    variable: variable,
    changeSubscription: subscription,
  }
}
