//! expect: 7 11 13 true true
class Position {
  x = 1
  copy(p: Position): void {
    this.x = p.x
  }
}
class Label {
  text = 'initial'
  copy(label: Label): void {
    this.text = label.text
  }
  set(text: string): void {
    this.text = text
  }
}
interface Cell {
  value: Position | Label | Float32Array | boolean | null
}
interface Table {
  [key: string]: Cell
}
interface Slots {
  origin: { value: Position }
  size: { value: Float32Array }
  label: { value: Label }
}

function publish(slots: Slots): Table {
  return { ...slots }
}
export function update(cell: Cell, next: Cell['value']): void {
  cell.value = next
}

const slots: Slots = {
  origin: { value: new Position() },
  size: { value: new Float32Array(2) },
  label: { value: new Label() }
}
const table = publish(slots)
const original = slots.origin.value
const p = new Position()
p.x = 7
slots.origin.value.copy(p)
const pair = new Float32Array([11, 12])
slots.size.value.set(pair)
const index = 1
slots.size.value[index] = 13
console.log(
  original.x,
  slots.size.value[0],
  slots.size.value[index],
  table.origin!.value === slots.origin.value,
  table.size!.value === slots.size.value
)
