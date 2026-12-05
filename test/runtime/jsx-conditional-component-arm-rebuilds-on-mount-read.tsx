//! compile-only
import { Component, Store } from '@geastack/core'

type Transit = { key: string; title: string; percent: number }

class Board extends Store {
  section = 'notes'
  transit: Transit | null = null
}
const board = new Board()

// Reads `row` in its body, outside any slot, as well as in one: the branch is decided when the component is built.
function TransitDetail(props: { row: Transit }) {
  if (props.row.percent >= 100) return <text>done</text>
  return <text>{props.row.title}</text>
}

class Screen extends Component {
  template() {
    return <view>{board.section === 'notes' && board.transit ? <TransitDetail row={board.transit} /> : null}</view>
  }
}
const tree = <Screen />
board.transit = { key: 'a', title: 'A', percent: 1 }
board.transit = { key: 'a', title: 'A', percent: 100 }
void tree
