//! compile-only
import { Component, Store } from '@geastack/core'

class Panel extends Store {
  sweeping = false
  framed = false
}
const panel = new Panel()

type DialProps = { label?: string; value: string; framed?: boolean; onToggle?: () => void }

class Dial extends Component {
  pressed = 0
  handleToggle = () => {
    this.pressed++
  }
  template(props: DialProps) {
    return (
      <view>
        {props.framed ? (
          <view class="dial-frame">{props.label}</view>
        ) : (
          <view class="dial-head">
            <text class="dial-label">{props.label}</text>
            <text class="dial-arm-value">{props.value}</text>
          </view>
        )}
        <text class="dial-value">{props.value}</text>
        <text class="dial-outer-label">{props.label}</text>
      </view>
    )
  }
}

class Screen extends Component {
  template() {
    return (
      <view>
        <Dial label={panel.sweeping ? 'Start' : 'Frequency'} value={panel.sweeping ? 'on' : 'off'} framed={panel.framed} />
      </view>
    )
  }
}
const tree = <Screen />
panel.sweeping = true
void tree
