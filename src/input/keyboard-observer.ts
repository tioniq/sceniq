import { addEventListener, DisposableAction, DisposableStore, emptyDisposable, type IDisposable } from "@tioniq/disposiq"
import { type EventObserver, LazyEventDispatcher } from "@tioniq/eventiq"

/**
 * Keyboard input of a focusable element. Nothing is prevented by default: Tab, browser shortcuts and
 * typing keep working, and a handler calls {@link KeyboardObserveEvent.preventDefault} only for the
 * keys it handles.
 */
export class KeyboardObserver implements IDisposable {
  private readonly _listeners = new DisposableStore()
  readonly onKeyDown: EventObserver<KeyboardObserveEvent>
  readonly onKeyUp: EventObserver<KeyboardObserveEvent>

  constructor(element: HTMLElement) {
    this.onKeyDown = createKeyEventObserver(element, "keydown", this._listeners)
    this.onKeyUp = createKeyEventObserver(element, "keyup", this._listeners)
  }

  /** Removes every key listener, whoever still subscribes; nothing is raised afterwards. The scene calls it. */
  dispose(): void {
    this._listeners.dispose()
  }
}

export interface KeyboardObserveEvent {
  readonly altKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly key: string
  readonly code: string
  /** Whether the key is held down and this event is an auto-repeat. */
  readonly repeat: boolean
  /** Marks the key as handled: the browser's own action for it is not taken. */
  preventDefault(): void
  readonly defaultPrevented: boolean
}

type KeyEventName = "keydown" | "keyup" | "keypress"

function createKeyEventObserver(
  element: HTMLElement,
  eventName: KeyEventName,
  listeners: DisposableStore,
): EventObserver<KeyboardObserveEvent> {
  return new LazyEventDispatcher<KeyboardObserveEvent>(dispatcher => {
    if (listeners.disposed) {
      return emptyDisposable
    }
    const listener = addEventListener(element, eventName, (e: KeyboardEvent) => {
      dispatcher.dispatch(convertKeyboardEvent(e))
    })
    listeners.add(listener)
    return new DisposableAction(() => {
      listeners.remove(listener)
      listener.dispose()
    })
  })
}

function convertKeyboardEvent(event: KeyboardEvent): KeyboardObserveEvent {
  return {
    altKey: event.altKey,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    key: event.key,
    code: event.code,
    repeat: event.repeat,
    preventDefault: () => event.preventDefault(),
    get defaultPrevented() {
      return event.defaultPrevented
    },
  }
}
