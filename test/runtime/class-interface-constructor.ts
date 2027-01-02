interface Cell {
  label: string
}
interface State {
  visible: boolean
  fields: Cell[]
}
class Row implements Cell {
  label = ''
}
class Store implements State {
  visible = false
  fields: Row[] = [new Row()]
}
function openPanel(state: State) {
  state.visible = true
  for (let i = 0; i < state.fields.length; i++) state.fields[i]!.label = 'open'
}
class Panel {
  private readonly view: State
  constructor(view: State) {
    this.view = view
  }
  close() {
    this.view.visible = false
    this.view.fields[0]!.label += '!'
  }
}
const store = new Store()
openPanel(store)
const panel = new Panel(store)
console.log(store.visible, store.fields[0]!.label)
const replacement = new Row()
replacement.label = 'closed'
store.fields[0] = replacement
panel.close()
console.log(store.visible, replacement.label)
//! expect: true open
//! expect: false closed!
