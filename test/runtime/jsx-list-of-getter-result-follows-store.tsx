//! compile-only
//! emitted-has: gea::jsx::reactiveListApply(

// A list slot whose array comes from a store GETTER that maps a store field
// into row records -- dwf-scope's DIO bar, `dio.pinViews.map(pin => <button
// data-mode={pin.mode}>{pin.label}</view>)` where `get pinViews()` maps
// `this.pins`. The getter re-runs when `pins` is written, so the slot must
// subscribe to `pins` through it and rebuild its rows. It rendered once and
// froze: the pin chips never changed while a text child in the same arm,
// reading the same getter's source, kept updating.
//
// Not run: JSX needs the engine's node type and a live document.
import { Component, Store } from '@geastack/core'

type Mode = 'in' | 'hi' | 'lo'

interface PinView {
  index: number
  mode: Mode
  label: string
}

class Pins extends Store {
  pins: Mode[] = ['in', 'in', 'in']
  isStatic = true

  get pinViews(): PinView[] {
    return this.pins.map((mode, index) => ({ index, mode, label: `${mode}${index}` }))
  }
  get allInputs(): boolean {
    return this.pins.every((mode) => mode === 'in')
  }
  cycle(index: number): void {
    this.pins = this.pins.map((mode, i) => (i === index ? (mode === 'in' ? 'hi' : 'in') : mode))
  }
}

const pins = new Pins()

class Bar extends Component {
  template(): JSX.Element {
    return (
      <view>
        {pins.isStatic ? (
          <view>
            <text>{pins.allInputs ? 'All Out' : 'All In'}</text>
            {pins.pinViews.map((pin) => (
              <view key={`pin-${pin.index}`} id={pin.mode}>
                <text>{pin.label}</text>
              </view>
            ))}
          </view>
        ) : (
          <view />
        )}
      </view>
    )
  }
}

class FlatBar extends Component {
  template(): JSX.Element {
    return (
      <view>
        {pins.pinViews.map((pin) => (
          <view key={`flat-${pin.index}`} id={pin.mode}>
            <text>{pin.label}</text>
          </view>
        ))}
      </view>
    )
  }
}

const tree: JSX.Element = (
  <view id="root">
    <Bar />
    <FlatBar />
  </view>
)
void tree
