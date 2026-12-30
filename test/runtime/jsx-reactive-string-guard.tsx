//! compile-only
//! emitted-has: gea::jsx::reactiveOptionalNodeApply
//! emitted-has: gea::jsx::reactivePropApply

// The img has no subscription until it exists. Its parent must observe the
// guard even on the first render, when the string arm is empty.
import { Component, Store } from '@geastack/core'

declare global {
  namespace JSX {
    interface IntrinsicElements {
      img: { src: string }
    }
  }
}

class Album extends Store {
  source = ''
}

const album = new Album()

class App extends Component {
  template(): JSX.Element {
    return <view>{album.source && <img src={album.source} />}</view>
  }
}

const tree: JSX.Element = <App />
album.source = 'first.png'
album.source = 'second.png'
album.source = ''
