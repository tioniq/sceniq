import {
  type CanvasHTMLAttributes,
  createElement,
  type CSSProperties,
  type ReactElement,
  type Ref,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react"
import { Scene, type SceneOptions } from "../scene"

/** What a setup callback may return: a cleanup function, a disposable, or nothing. */
// biome-ignore lint/suspicious/noConfusingVoidType: as in React's EffectCallback, `void` lets a setup that returns nothing (or another void call) pass; `undefined` would reject it
export type SceneSetupResult = void | (() => void) | { dispose(): void }

/**
 * Creates a {@link Scene} on the canvas `ref` points at once it is mounted, calls `setup` with it,
 * and disposes both on unmount. `setup` runs again only when `deps` change.
 *
 * ```tsx
 * function Chart() {
 *   const ref = useRef<HTMLCanvasElement>(null)
 *   useScene(ref, scene => {
 *     const layer = scene.createSurface().createLayer()
 *     layer.add(new TextView({ text: "Hello" }))
 *   })
 *   return <canvas ref={ref} style={{ width: "100%", height: 300 }} />
 * }
 * ```
 */
export function useScene(
  ref: RefObject<HTMLCanvasElement | null>,
  setup: (scene: Scene) => SceneSetupResult,
  deps: ReadonlyArray<unknown> = [],
  options?: SceneOptions,
): RefObject<Scene | null> {
  const sceneRef = useRef<Scene | null>(null)
  const setupRef = useRef(setup)
  setupRef.current = setup
  // biome-ignore lint/correctness/useExhaustiveDependencies: the caller's deps decide when to set up again
  useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (!context) {
      return
    }
    const scene = new Scene(context, options)
    let result: SceneSetupResult
    try {
      result = setupRef.current(scene)
    } catch (error) {
      scene.dispose()
      throw error
    }
    sceneRef.current = scene
    return () => {
      if (typeof result === "function") {
        result()
      } else if (result) {
        result.dispose()
      }
      scene.dispose()
      sceneRef.current = null
    }
  }, [ref, ...deps])
  return sceneRef
}

export interface SceneCanvasProps extends Omit<CanvasHTMLAttributes<HTMLCanvasElement>, "children" | "ref"> {
  /**
   * Builds the drawing: called with a new scene once the canvas is mounted, and again (on a new scene)
   * whenever `deps` change. What it returns is disposed with the scene.
   */
  readonly setup: (scene: Scene) => SceneSetupResult
  /** When to tear the scene down and set it up again. Default: never, for the life of the component. */
  readonly deps?: ReadonlyArray<unknown>
  /** Options for the scene, read when it is created. */
  readonly options?: SceneOptions
  /** Receives the scene while it exists (null before mount and after unmount). */
  readonly sceneRef?: Ref<Scene | null>
  /** Receives the canvas element. */
  readonly canvasRef?: Ref<HTMLCanvasElement | null>
}

const defaultStyle: CSSProperties = { display: "block", width: "100%", height: "100%" }

/**
 * A `<canvas>` with a {@link Scene} on it, for React. The canvas fills its parent by default (give
 * the parent a size, or pass `style`); the scene keeps its bitmap matched to the canvas's CSS size
 * and the device pixel ratio by itself. The canvas is focusable (`tabIndex` 0), so keyboard controls
 * such as `+`/`-` zoom work once it is clicked.
 *
 * ```tsx
 * <SceneCanvas
 *   style={{ height: 400 }}
 *   setup={scene => {
 *     const surface = scene.createSurface()
 *     surface.createLayer().add(new TextView({ text: "Hello" }))
 *     return attachZoomPan(scene, surface)
 *   }}
 * />
 * ```
 *
 * Changing data does not need `deps`: bind views to eventiq variables and set the variables from
 * React (for example in an effect), and only the layers that show them redraw.
 */
export function SceneCanvas(props: SceneCanvasProps): ReactElement {
  const { setup, deps, options, sceneRef, canvasRef, style, tabIndex, ...rest } = props
  const ref = useRef<HTMLCanvasElement | null>(null)
  useScene(
    ref,
    s => {
      const result = setup(s)
      setRef(sceneRef, s)
      return () => {
        setRef(sceneRef, null)
        if (typeof result === "function") {
          result()
        } else if (result) {
          result.dispose()
        }
      }
    },
    deps ?? [],
    options,
  )
  useImperativeHandle(canvasRef, () => ref.current as HTMLCanvasElement, [])
  return createElement("canvas", {
    ...rest,
    ref,
    tabIndex: tabIndex ?? 0,
    style: style ? { ...defaultStyle, ...style } : defaultStyle,
  })
}

function setRef<T>(ref: Ref<T> | undefined, value: T): void {
  if (!ref) {
    return
  }
  if (typeof ref === "function") {
    ref(value)
    return
  }
  ;(ref as { current: T }).current = value
}
