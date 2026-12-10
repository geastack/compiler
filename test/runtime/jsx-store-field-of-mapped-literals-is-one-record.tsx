//! compile-only
//! emitted-lacks: makeLiveViewWithOrigin<
//! emitted-lacks: return (std::move(
// A store field typed `Card[]` initialised with `ITEMS.map(() => ({ ... }))`: the callback's
// return type is inferred from the literal, so the map builds the literal's own record while the
// field holds Card -- a record whose fields the template binds, and so carries cells. The array
// must be built as Card from the start; built as the literal's plain record and wrapped as live
// views of Card, it had no cell owner and the first template subscription threw
// "a reactive view has no cell owner in its native family" at mount.
import { Component, Store } from '@geastack/core'

type Item = { name: string }
const ITEMS: Item[] = [{ name: 'a' }, { name: 'b' }, { name: 'c' }]

type Card = { left: number; alpha: number }

class Shell extends Store {
  cards: Card[] = ITEMS.map(() => ({ left: 0, alpha: 1 }))
}
const shell = new Shell()

class Screen extends Component {
  template() {
    return (
      <view>
        {shell.cards.map((card) => (
          <view style={{ left: card.left, opacity: card.alpha }} />
        ))}
      </view>
    )
  }
}
const tree = <Screen />
shell.cards[1]!.left = 40
shell.cards[1]!.alpha = 0.5
console.log(shell.cards.length, shell.cards[1]!.left, shell.cards[1]!.alpha)
void tree
