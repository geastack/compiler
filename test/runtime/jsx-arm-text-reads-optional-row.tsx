//! compile-only
//! emitted-has: gea::jsx::subscribeSignal(
// A slot inside `target !== undefined ? ... : null` reads a field of `target`,
// an optional row of a store array. `T | undefined` keeps its `Optional`
// (a pointer cannot spell `undefined`), so the slot subscribes through that
// carrier: an absent row has nothing to subscribe to, a present one does.
import { Component, Store } from '@geastack/core'

interface Volume {
  id: string
  label: string
}

class Board extends Store {
  volumes: Volume[] = []
  current = 'a'
}
const board = new Board()

function moveTarget(current: string): Volume | undefined {
  for (const volume of board.volumes) if (volume.label !== current) return volume
  return undefined
}

function Page(props: { current: string }) {
  const target = moveTarget(props.current)
  return <view>{target !== undefined ? <text>{`Move to ${target.label}`}</text> : null}</view>
}

class Screen extends Component {
  template() {
    return <Page current={board.current} />
  }
}
const tree = <Screen />
board.volumes = [{ id: 'b', label: 'b' }]
board.current = 'c'
void tree
