import {
  type CanBeDisposable,
  DisposableAction,
  DisposableStore,
  type Disposiq,
  type IDisposable,
  toDisposable,
} from "@tioniq/disposiq"
import {
  type EqualityComparer,
  type EventObserver,
  FuncVar,
  isVariableOf,
  type IVary,
  LazyEventDispatcher,
  type Var,
  type VarOrVal,
  Vary,
} from "@tioniq/eventiq"

/**
 * What {@link LiveObject.handleSubscribed} may return: something to dispose when the object stops
 * being live, or nothing.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: an override that returns nothing is inferred as `void`, which `undefined` would reject
export type SubscribedResult = CanBeDisposable | null | undefined | void

/**
 * An object whose properties are eventiq variables and which raises {@link onChanged} when any of
 * them changes. It subscribes to its variables only while someone subscribes to `onChanged`, and
 * drops those subscriptions when the last subscriber leaves: a view in a layer is live, a view taken
 * out is inert and can be collected.
 *
 * Subclasses declare their state with {@link createVar} (a variable of their own), {@link createVary}
 * (a value or someone else's variable, followed), {@link registerVar} and {@link registerEvent}.
 */
export class LiveObject {
  /**
   * What raises onChanged while the object is live: variables (followed silently) and events. Kept as
   * the objects themselves, with one shared callback, rather than two closures each: a view has a
   * dozen variables and there may be tens of thousands of views.
   */
  private readonly _vars: Var<unknown>[] = []
  private readonly _events: EventObserver<unknown>[] = []
  private readonly _custom: (() => IDisposable)[] = []
  private readonly _invalidatorDisposables = new DisposableStore()
  private readonly _onChanged: LazyEventDispatcher
  private readonly _dispatch = (): void => this.invalidate()

  constructor() {
    this._onChanged = new LazyEventDispatcher(() => {
      const store = this._invalidatorDisposables
      const dispatch = this._dispatch
      for (const variable of this._vars) {
        store.add(variable.subscribeSilent(dispatch))
      }
      for (const event of this._events) {
        store.add(event.subscribe(dispatch))
      }
      for (const custom of this._custom) {
        store.add(custom())
      }
      const subscription = this.handleSubscribed()
      if (subscription) {
        this._invalidatorDisposables.add(toDisposable(subscription))
      }
      return new DisposableAction(() => {
        this._invalidatorDisposables.disposeCurrent()
        this.handleUnsubscribed()
      })
    })
  }

  /** Raised when any registered variable or event changes. Subscribing makes the object live. */
  get onChanged(): EventObserver {
    return this._onChanged
  }

  protected invalidate(): void {
    this._onChanged.dispatch()
  }

  protected handleSubscribed(): SubscribedResult {}

  protected handleUnsubscribed(): void {}

  /** Follows an existing variable: a change of it raises {@link onChanged}. */
  protected registerVar<T, TVar extends Var<T>>(variable: TVar): TVar {
    this._addVar(variable)
    return variable
  }

  /** A new variable owned by this object; setting it raises {@link onChanged}. */
  protected createVar<T>(value: T, equalityComparer?: EqualityComparer<T>): Vary<T>

  protected createVar<
    T extends {
      equals(other: T): boolean
    },
  >(value: T, useEqualsMethodOrProvideEqualityComparer?: true | EqualityComparer<T>): Vary<T>

  protected createVar<T>(value: T, equalityComparer?: EqualityComparer<T> | true): Vary<T> {
    const comparer: EqualityComparer<T> | undefined =
      equalityComparer === true ? (equalsMethodEqualityComparer as EqualityComparer<T>) : equalityComparer
    const vary = new Vary<T>(value, comparer)
    this._addVar(vary)
    return vary
  }

  /**
   * A variable for an option that may be a plain value or a variable: a plain value starts a variable
   * of its own, a variable is followed while this object is live. Either way a change raises
   * {@link onChanged}.
   */
  protected createVary<T>(value: VarOrVal<T>, equalityComparer?: EqualityComparer<T>): IVary<T>

  protected createVary<
    T extends {
      equals(other: T): boolean
    },
  >(value: VarOrVal<T>, useEqualsMethodOrProvideEqualityComparer?: true | EqualityComparer<T>): IVary<T>

  protected createVary<T>(value: VarOrVal<T>, equalityComparer?: EqualityComparer<T> | true): IVary<T> {
    const comparer: EqualityComparer<T> | undefined =
      equalityComparer === true ? (equalsMethodEqualityComparer as EqualityComparer<T>) : equalityComparer
    if (isVariableOf<T>(value)) {
      const funcVary = new FuncVar<T>(
        vary =>
          value.subscribe(v => {
            vary.value = v
          }),
        () => value.value,
        comparer
      )
      this._addVar(funcVary)
      return funcVary
    }
    const vary = new Vary<T>(value, comparer)
    this._addVar(vary)
    return vary
  }

  protected registerEvent<T, TObserver extends EventObserver<T>>(event: TObserver): TObserver {
    const observer = event as EventObserver<unknown>
    this._events.push(observer)
    if (this._onChanged.hasSubscription) {
      this._invalidatorDisposables.add(observer.subscribe(this._dispatch))
    }
    return event
  }

  protected registerTempEvent<T, TObserver extends EventObserver<T>>(event: TObserver): Disposiq {
    const invalidatorDisposables = new DisposableStore()
    const invalidator = () => {
      const subscription = event.subscribe(() => this.invalidate())
      invalidatorDisposables.add(subscription)
      return new DisposableAction(() => {
        subscription.dispose()
        invalidatorDisposables.remove(subscription)
      })
    }
    const subscriptions = new DisposableStore()
    this._custom.push(invalidator)
    subscriptions.add(() => {
      const index = this._custom.indexOf(invalidator)
      if (index >= 0) {
        this._custom.splice(index, 1)
      }
    })
    if (this._onChanged.hasSubscription) {
      const subscription = invalidator()
      this._invalidatorDisposables.add(subscription)
      subscriptions.add(() => {
        this._invalidatorDisposables.remove(subscription)
      })
    }
    subscriptions.add(invalidatorDisposables)
    return subscriptions
  }

  private _addVar(variable: Var<unknown>): void {
    this._vars.push(variable)
    if (this._onChanged.hasSubscription) {
      this._invalidatorDisposables.add(variable.subscribeSilent(this._dispatch))
    }
  }
}

function equalsMethodEqualityComparer<
  T extends {
    equals(other: T): boolean
  },
>(a: T, b: T): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return a.equals(b)
}
