//! compile-only
//! emitted-has: gea::embedded::ui::Signal<bool> open;
//! emitted-has: gea::embedded::ui::Signal<std::string> label;
//! emitted-has: gea::embedded::ui::Signal<bool> busy;
//! emitted-lacks: > pressedAt;
//! emitted-lacks: > hidden;
//! emitted-lacks: toggle__rev
//! emitted-lacks: handlerFn__rev
//! emitted-lacks: > title;
//! emitted-lacks: > kind;
//! emitted-has: gea::embedded::ui::Signal<void> rows__rev;
//! emitted-has: gea::embedded::ui::Signal<void> config__rev;
//! emitted-has: gea::embedded::ui::Signal<long long> count;
//! emitted-lacks: seeded__rev
//! emitted-has: gea::embedded::ui::Signal<void> copied__rev;
//! emitted-has: gea::embedded::ui::Signal<void> iterated__rev;
//! emitted-lacks: labels__rev
//! emitted-lacks: fixedRows__rev

// Every component's fields are reactive, as on the web, and a field is a cell
// exactly when a template can read it and something can change it after the
// component is built. `Component` and `ReactiveComponent` are
// one class: before, a plain `Component` celled nothing, so `this.open = ...` in
// a handler left the class it drives as it was built.
//
// - `open` is read by a slot directly, `label` through a getter the template
//   reads, `busy` through a method the template calls: all three are cells.
// - `pressedAt` is written by a handler and read by nothing on screen, `hidden`
//   is never read: both stay plain members.
// - `toggle` is handed to an event attribute, and `handlerFn` is only assigned
//   in the template body: naming a handler or writing a field is not a read.
// - `title` is read but set only by its constructor, and `kind` is read but
//   never written after its initializer: the first render already shows the
//   only value either will hold, so both stay plain members.
// - `rows` is never reassigned, only pushed to, and `config` only written into
//   (`this.config.level = ...`): the objects they hold change, so both keep a
//   revision cell. `fixedRows` is only read, and `seeded` is pushed to only by
//   its own constructor, so both stay plain.
// - `copied` and `iterated` hold objects that are written through a copy of the
//   array (`slice()`) and through `values()`: the copy is new, its elements are
//   not, so both keep a revision cell. `labels` holds strings, which a copy
//   cannot change in place, so its `slice()` changes nothing.
// - `count` is written through an alias of `this` (`const self = this`), which
//   the IR sees as a write to a receiver of this class like any other.
import { Component, ReactiveComponent } from '@geastack/core'

class Panel extends Component {
  open = false
  pressedAt = 0
  handlerFn: () => void = () => {}
  toggle = (): void => {
    this.pressedAt = this.pressedAt + 1
    this.open = !this.open
    this.handlerFn()
  }
  template(): JSX.Element {
    this.handlerFn = () => {}
    return <view class={this.open ? 'open' : 'closed'} click={this.toggle} />
  }
}

class Badge extends ReactiveComponent {
  label = ''
  busy = false
  hidden = false
  title: string
  kind = 'badge'
  rows: string[] = []
  fixedRows: string[] = ['a', 'b']
  seeded: string[] = []
  copied: { on: boolean }[] = [{ on: false }]
  iterated: { on: boolean }[] = [{ on: false }]
  labels: string[] = ['x']
  config = { level: 1 }
  count = 0
  constructor() {
    super()
    this.title = 'Badge'
    this.rows.push('first')
    this.seeded.push('only')
  }
  add(row: string): void {
    this.rows.push(row)
    this.config.level = this.config.level + 1
    const self = this
    self.count = self.count + 1
    const first = this.copied.slice()[0]
    if (first !== undefined) first.on = true
    for (const row of this.iterated.values()) row.on = true
    const names = this.labels.slice()
    names.push('y')
  }
  update(text: string): void {
    this.label = text
    this.busy = !this.busy
  }
  get shown(): string {
    return `${this.label}!`
  }
  state(): string {
    return this.busy ? 'busy' : 'idle'
  }
  template(): JSX.Element {
    return (
      <view
        class={this.state()}
        id={this.kind}
        click={() => {
          this.update('next')
          this.add('row')
        }}
      >
        <text>{this.title}</text>
        <text>{this.shown}</text>
        <text>{`${this.rows.length} ${this.fixedRows.length} ${this.seeded.length} ${this.copied.length} ${this.iterated.length} ${this.labels.length} ${this.config.level} ${this.count}`}</text>
      </view>
    )
  }
}

const tree: JSX.Element = (
  <view id="root">
    <Panel />
    <Badge />
  </view>
)
