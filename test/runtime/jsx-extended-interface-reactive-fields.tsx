//! compile-only
import { Component, Store } from '@geastack/core'

interface Row {
  id: number
  title: string
}

// A recycled list slot: a Row plus where it sits. Its own members are bound by
// the row's style and must be held in cells like the inherited ones.
interface Slot extends Row {
  slot: number
  top: number
  shown: boolean
}

class List extends Store {
  rows: Row[] = [
    { id: 1, title: 'one' },
    { id: 2, title: 'two' }
  ]
  slots: Slot[] = []

  fill() {
    for (let k = 0; k < 2; k++) {
      const row = this.rows[k]!
      this.slots.push({ slot: k, id: row.id, title: row.title, top: k * 40, shown: true })
    }
  }

  move(k: number, top: number) {
    const slot = this.slots[k]!
    if (slot.top != top) slot.top = top
    if (slot.shown != top >= 0) slot.shown = top >= 0
  }
}
const list = new List()

// Writes arrive through a parameter in a class that does not own the array,
// as a recycling controller re-fills a slot in place.
class Recycler {
  layout() {
    if (list.slots.length != 2) {
      const fresh: Slot[] = []
      for (let k = 0; k < 2; k++) fresh.push(this.slotFor(k, -1))
      list.slots = fresh
    }
    for (let k = 0; k < 2; k++) this.fill(list.slots[k]!, this.slotFor(k, k + 1))
  }

  fill(slot: Slot, next: Slot) {
    if (slot.title != next.title) slot.title = next.title
    if (slot.top != next.top) slot.top = next.top
    if (slot.shown != next.shown) slot.shown = next.shown
  }

  slotFor(slot: number, idx: number): Slot {
    if (idx < 0 || idx >= list.rows.length) return { slot, id: 0, title: '', top: 0, shown: false }
    const row = list.rows[idx]!
    return { slot, id: row.id, title: row.title, top: idx * 40, shown: true }
  }
}
const recycler = new Recycler()
class Screen extends Component {
  template() {
    return (
      <view>
        {list.slots.map((slot) => (
          <view key={slot.slot} style={{ top: slot.top, display: slot.shown ? 'flex' : 'none' }}>
            <text>{slot.title}</text>
          </view>
        ))}
      </view>
    )
  }
}
const tree = <Screen />
list.fill()
list.move(1, 120)
recycler.layout()
void tree
