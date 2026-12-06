import { EventDispatcher, type EventObserver } from "@tioniq/eventiq"
import { Size } from "../geo/size"
import type { IndentOptions } from "../layouts/layout"

export type Indent = {
  left: number
  right: number
  top: number
  bottom: number
}

export class IndentImpl implements Indent {
  private readonly _onChanged = new EventDispatcher()
  private _left: number
  private _right: number
  private _top: number
  private _bottom: number

  constructor(left: number, right: number, top: number, bottom: number) {
    this._left = left
    this._right = right
    this._top = top
    this._bottom = bottom
  }

  get left(): number {
    return this._left
  }

  set left(value: number) {
    this._left = value
    this._onChanged.dispatch()
  }

  get right(): number {
    return this._right
  }

  set right(value: number) {
    this._right = value
    this._onChanged.dispatch()
  }

  get top(): number {
    return this._top
  }

  set top(value: number) {
    this._top = value
    this._onChanged.dispatch()
  }

  get bottom(): number {
    return this._bottom
  }

  set bottom(value: number) {
    this._bottom = value
    this._onChanged.dispatch()
  }

  get onChanged(): EventObserver {
    return this._onChanged
  }

  set value(value: number) {
    this._left = value
    this._right = value
    this._top = value
    this._bottom = value
    this._onChanged.dispatch()
  }

  get horizontal(): number {
    return this._left + this._right
  }

  get vertical(): number {
    return this._top + this._bottom
  }

  get size(): Size {
    return new Size(this.horizontal, this.vertical)
  }

  set horizontal(value: number) {
    this._left = value
    this._right = value
    this._onChanged.dispatch()
  }

  set vertical(value: number) {
    this._top = value
    this._bottom = value
    this._onChanged.dispatch()
  }

  copy(): IndentImpl {
    return new IndentImpl(this._left, this._right, this._top, this._bottom)
  }

  static readonly zero: IndentImpl = /* @__PURE__ */ new IndentImpl(0, 0, 0, 0)

  static from(indent: Indent): IndentImpl {
    return new IndentImpl(indent.left, indent.right, indent.top, indent.bottom)
  }

  static all(value: number): IndentImpl {
    return new IndentImpl(value, value, value, value)
  }

  static symmetric(horizontal: number, vertical: number): IndentImpl {
    return new IndentImpl(horizontal, horizontal, vertical, vertical)
  }

  static horizontal(left: number, right: number): IndentImpl {
    return new IndentImpl(left, right, 0, 0)
  }

  static vertical(top: number, bottom: number): IndentImpl {
    return new IndentImpl(0, 0, top, bottom)
  }

  static determine(indent?: IndentOptions): IndentImpl {
    if (!indent) {
      return IndentImpl.all(0)
    }
    if (typeof indent === "number") {
      return IndentImpl.all(indent)
    }
    if (typeof indent !== "object") {
      return IndentImpl.all(0)
    }
    if ("horizontal" in indent || "vertical" in indent) {
      return IndentImpl.symmetric(indent.horizontal ?? 0, indent.vertical ?? 0)
    }
    return new IndentImpl(
      (indent as Partial<Indent>).left ?? 0,
      (indent as Partial<Indent>).right ?? 0,
      (indent as Partial<Indent>).top ?? 0,
      (indent as Partial<Indent>).bottom ?? 0
    )
  }
}
