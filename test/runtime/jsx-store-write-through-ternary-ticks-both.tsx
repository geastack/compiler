//! compile-only
//! emitted-has: ->left__rev.notify();
//! emitted-has: ->right__rev.notify();
import { Component, Store } from './_component-framework.js'

// A store write through a value that is one of two fields' objects
// (`which === 1 ? panel.left : panel.right`) ticks both fields' revisions:
// which one it held is decided at run time. Before, only the first arm's
// revision ticked, so a write that landed on `right` never reached a slot
// reading it.
type Channel = { level: number; on: boolean }

class Panel extends Store {
  left: Channel = { level: 1, on: true }
  right: Channel = { level: 2, on: false }
}

const panel = new Panel()

export function setLevel(which: 1 | 2, level: number): void {
  const channel = which === 1 ? panel.left : panel.right
  channel.level = level
}

class View extends Component {
  template(): JSX.Element {
    return (
      <view>
        <view width={panel.left.level} />
        <view width={panel.right.level} />
      </view>
    )
  }
}

const tree = <View />
void tree
setLevel(panel.left.on ? 2 : 1, 5)
