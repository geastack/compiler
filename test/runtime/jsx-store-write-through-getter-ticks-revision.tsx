//! compile-only
//! emitted-has: ->left__rev.notify();
//! emitted-has: ->right__rev.notify();
import { Component, Store } from './_component-framework.js'

// A store field written THROUGH a getter's result ticks the revision of every
// field that getter can answer. `current` is `left` or `right`, so
// `this.current.level = v` changes the object one of them holds, and a slot
// that reads `left`'s revision has to re-read -- before, the write rendered as
// a plain member store and the slot kept its first value.
type Channel = { level: number; on: boolean }

class Panel extends Store {
  active = 1
  left: Channel = { level: 1, on: true }
  right: Channel = { level: 2, on: false }
  get current(): Channel {
    return this.active === 1 ? this.left : this.right
  }
  set level(value: number) {
    this.current.level = value
  }
  get level(): number {
    return this.current.level
  }
}

const panel = new Panel()

class View extends Component {
  template(): JSX.Element {
    return <view width={panel.level} />
  }
}

const tree = <View />
void tree
panel.level = 3
