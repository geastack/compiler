//! compile-only
//! emitted-lacks: makeLiveViewWithOrigin<
//! emitted-lacks: appendRangeConvertedReleasing
// The launcher's own shape: a store field `Card[]` filled by
// `APPS.map(() => ({ ... }))` whose literal names constants and a boolean.
// The literal must be laid out as Card -- built as its own record and
// converted, every element became a live view with no cell owner.
import { Component, Store } from '@geastack/core'

type App = { name: string; icon: string }
const APPS: App[] = [
  { name: 'a', icon: 'a.png' },
  { name: 'b', icon: 'b.png' }
]
const CARD = 120
const ICON = 64

type Card = {
  shown: boolean
  left: number
  top: number
  size: number
  iconOpacity: number
}

class Shell extends Store {
  cards: Card[] = APPS.map(() => ({ shown: false, left: -1000, top: 0, size: CARD, iconOpacity: ICON }))
}
const shell = new Shell()

class Screen extends Component {
  template() {
    return (
      <view>
        {shell.cards.map((card) =>
          card.shown ? <view style={{ left: card.left, top: card.top, width: card.size, opacity: card.iconOpacity }} /> : null
        )}
      </view>
    )
  }
}
const tree = <Screen />
shell.cards[1]!.left = 40
void tree
