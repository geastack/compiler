//! expect: 0 255 3 5
//! expect: true
//! expect: 5 7 true
type Saved = Uint16Array | Int8Array
function restore(target: Uint8Array | Int32Array, saved?: Saved): void {
  target.set(saved!, 1)
}
const bytes = new Uint8Array(3)
const words = new Int32Array(2)
restore(bytes, new Int8Array([-1, 3]))
restore(words, new Uint16Array([5]))
console.log(bytes[0], bytes[1], bytes[2], words[1])
try {
  restore(bytes)
} catch (error) {
  console.log(error instanceof TypeError)
}

interface Cell {
  value: Float32Array | null | boolean | number
}
interface Slots {
  buffer: { value: Float32Array }
}
function expose(slots: Slots): Record<string, Cell> {
  return { ...slots }
}
export function update(cell: Cell, value: Cell['value']): void {
  cell.value = value
}
const slots: Slots = { buffer: { value: new Float32Array([5, 7]) } }
const table = expose(slots)
const output = new Float32Array(2)
output.set(slots.buffer.value)
console.log(output[0], output[1], table.buffer!.value === slots.buffer.value)
export {}
