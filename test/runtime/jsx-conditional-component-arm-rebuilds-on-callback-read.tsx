//! compile-only
import { Component, Store } from '@geastack/core'

type Leg = { key: string; title: string; mode: string }

class Board extends Store {
  section = 'notes'
  legs: Leg[] = []
  mode = 'bus'
  limit = 1
}
const board = new Board()

const holds = (test: () => boolean): boolean => test()

// Reads `mode` and `limit` in slots, which alone would refresh them in place, and also inside callbacks that run while
// the component is built -- an array method's and a helper's -- so a new value reaches it only by building it again.
function LegList(props: { legs: Leg[]; mode: string; limit: number }) {
  const visible = props.legs.filter((leg) => leg.mode === props.mode)
  if (holds(() => visible.length > props.limit)) return <text>{props.limit}</text>
  return <text>{props.mode}</text>
}

// Reads `mode` inside a callback a slot runs as well as in a slot of its own: both slots re-run when the prop is
// refreshed in place.
function LegCount(props: { legs: Leg[]; mode: string }) {
  return (
    <view>
      <text>{props.legs.filter((leg) => leg.mode === props.mode).length}</text>
      <text>{props.mode}</text>
    </view>
  )
}

class Screen extends Component {
  template() {
    return (
      <view>
        {board.section === 'notes' ? <LegList legs={board.legs} mode={board.mode} limit={board.limit} /> : null}
        {board.section === 'count' ? <LegCount legs={board.legs} mode={board.mode} /> : null}
      </view>
    )
  }
}
const tree = <Screen />
board.mode = 'tram'
board.limit = 2
void tree
