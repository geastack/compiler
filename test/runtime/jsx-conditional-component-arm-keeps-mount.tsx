//! compile-only
import { Component, Store } from '@geastack/core'

type Transit = { key: string; title: string; percent: number }

class Board extends Store {
  section = 'notes'
  selected = ''
  transit: Transit | null = null
}
const board = new Board()

function LiveCard(props: { row: Transit }) {
  return <text>{props.row.percent}</text>
}

function TransitDetail(props: { row: Transit }) {
  return (
    <view>
      <text>{props.row.title}</text>
      <LiveCard row={props.row} />
    </view>
  )
}

class Screen extends Component {
  template() {
    return <view>{board.section === 'notes' && !board.selected && board.transit ? <TransitDetail row={board.transit} /> : null}</view>
  }
}
const tree = <Screen />
board.transit = { key: 'a', title: 'A', percent: 1 }
board.transit = { key: 'a', title: 'A', percent: 2 }
void tree
