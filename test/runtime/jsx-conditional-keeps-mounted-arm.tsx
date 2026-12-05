//! compile-only
//! emitted-has: gea::jsx::reactiveNodeApply(
//! emitted-has: ->geaArmNode = (gea::embedded::ui::NodeHandle());
//! emitted-has: return gea_e->c0->geaArmNode;
//! emitted-has: ::notes__rev, gea_apply);
//! emitted-has: ::open, gea_apply);

// A conditional child whose condition reads more than its arm depends on: the list below must not be rebuilt
// when a note changes and the library is still not empty. The slot transform keeps the mounted arm in a cache
// local of the template frame, and the runtime leaves the slot alone when the thunk hands back that node.
import { Component, Store } from '@geastack/core'

class Library extends Store {
  notes: string[] = []
  loading = false
  open = false
}

const library = new Library()

function NoteList(): JSX.Element {
  return <view id="list" />
}

class App extends Component {
  template(): JSX.Element {
    return (
      <view>
        {!library.loading && library.notes.length === 0 ? <view id="empty" /> : <NoteList />}
        {library.open ? <view id="panel" /> : null}
      </view>
    )
  }
}

const tree: JSX.Element = <App />
