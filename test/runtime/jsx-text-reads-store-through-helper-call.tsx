//! compile-only
//! emitted-has: ::clock, gea_apply);
// A text slot that is only a call, `{clockText()}`, has no property access of
// its own: the store read is inside the helper. It still depends on
// `status.clock`, so it is a slot to re-run, and its thunk subscribes to the
// field the census finds through the call. Screened out as "reads nothing",
// it rendered once -- GeaOS's status-bar clock stayed at the minute it mounted.
import { Component, Store } from '@geastack/core'

class Status extends Store {
  clock = ''
}
const status = new Status()

function clockText(): string {
  return status.clock !== '' ? status.clock : '--:--'
}

class Bar extends Component {
  template() {
    return (
      <view>
        <text>{clockText()}</text>
      </view>
    )
  }
}
const tree = <Bar />
status.clock = '14:46'
void tree
