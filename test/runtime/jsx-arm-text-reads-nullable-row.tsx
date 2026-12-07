//! compile-only
//! emitted-has: gea::jsx::subscribeSignal(
//! emitted-lacks: Optional<gea::Ref<
// A slot inside `target !== null ? ... : null` reads a field of `target`, a
// nullable row of a store array. `Volume | null` over a shared record is the
// record's own `Ref` -- a null handle is the absence, exactly as for a class --
// so the slot subscribes through the handle and no second absence flag exists
// for it to trip on.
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

function moveTarget(current: string): Volume | null {
  for (const volume of board.volumes) if (volume.label !== current) return volume
  return null
}

function Page(props: { current: string }) {
  const target = moveTarget(props.current)
  return <view>{target !== null ? <text>{`Move to ${target.label}`}</text> : null}</view>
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
