//! compile-only
//! emitted-has: gea::jsx::reactiveStyleObjectApply(
//! emitted-has: gea::jsx::styleProperty(__gea_node, __gea_key, "left",
//! emitted-has: gea::jsx::styleProperty(__gea_node, __gea_key, "top",
//! emitted-has: std::string{}
//! emitted-lacks: "style", v

// A ternary style prop whose arms are distinct record shapes (`cond ? { ... } : {}`)
// derives a `TaggedUnion` of generated record structs. C++ has no reflection to
// enumerate a generated struct inside `gea::jsx::prop`, so `emitElementProp`
// switches on the union index, writes each arm's members through `styleProperty`,
// and clears properties absent from the active arm when reactive.
import { Component, Store } from '@geastack/core'

class PanelStore extends Store {
  active = true
}

const store = new PanelStore()
const staticOn: boolean = true

class Panel extends Component {
  template(): JSX.Element {
    return (
      <view style={store.active ? { left: 10, top: 20 } : {}}>
        <view style={staticOn ? { width: 40 } : {}} />
      </view>
    )
  }
}

const tree: JSX.Element = (
  <view id="root">
    <Panel />
  </view>
)
