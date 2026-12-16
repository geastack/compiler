//! compile-only
import { Component, Store } from '@geastack/core'

type Item = { id: string }

class Source extends Store {
  id = 'source'
  listed = false
  items: Item[] = [{ id: 'a' }, { id: 'b' }]
}
const source = new Source()

class Choice extends Store {
  picked = ''
}
const choice = new Choice()

function describe(s: Source): string {
  return s.listed ? 'listed' : 'hidden'
}

function Row(props: { item: Item; picked: boolean }) {
  return <view class={props.picked ? 'picked' : 'plain'}>{props.picked ? 'SURE' : 'DELETE'}</view>
}

function Items(props: { source: Source; picked: string }) {
  return (
    <view>
      <text style={{ left: 3, '--displayMode': describe(props.source) }}>{describe(props.source)}</text>
      {props.source.items.map((item) => (
        <Row item={item} picked={props.picked === `${props.source.id}/${item.id}`} />
      ))}
    </view>
  )
}

class Screen extends Component {
  template() {
    return (
      <view>
        <Items source={source} picked={choice.picked} />
      </view>
    )
  }
}
const tree = <Screen />
choice.picked = 'source/a'
source.listed = true
void tree
