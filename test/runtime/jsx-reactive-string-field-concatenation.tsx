//! compile-only
//! emitted-has: gea::embedded::ui::Signal<std::string> name;
//! emitted-has: static_cast<const std::string&>(

// A reactive store's element record celled its string field, so a read of it
// through a record parameter is the `Signal<std::string>` member itself, and a
// concatenation passed it straight into `gea::concatStrings({...})`. Its
// pieces are `string_view`s, which a Signal reaches only through two user
// conversions -- one more than an initializer list allows -- so the C++ did
// not compile. Home's install notices (`app.name + " cannot open"`) stopped
// its ESP32 build.
//
// Not run: JSX needs the engine's node type and a live document.
import { Component, Store } from '@geastack/core'

interface Installed {
  id: string
  name: string
  trust: string
  developer: string
}

class Shelf extends Store {
  apps: Installed[] = []
  title = ''
  text = ''
}

const shelf = new Shelf()

function notice(title: string, text: string): void {
  shelf.title = title
  shelf.text = text
}

export function launch(app: Installed): void {
  if (app.trust === 'revoked') {
    notice(app.name + ' cannot open', 'Its developer (' + app.developer + ') was revoked.')
    return
  }
  shelf.text = app.trust === 'unsigned' ? app.name + ' is not signed.' : app.name + ' is signed by ' + app.developer + '.'
}

class Tiles extends Component {
  template(): JSX.Element {
    return (
      <view>
        {shelf.apps.map((app) => (
          <view>{app.name}</view>
        ))}
        <view>{shelf.title}</view>
        <view>{shelf.text}</view>
      </view>
    )
  }
}

const tree: JSX.Element = (
  <view id="root">
    <Tiles />
  </view>
)
void tree
shelf.apps = [{ id: 'a', name: 'Ember', trust: 'revoked', developer: 'dev' }]
launch(shelf.apps[0]!)
