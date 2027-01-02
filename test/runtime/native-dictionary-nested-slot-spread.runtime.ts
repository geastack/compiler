//! expect: true true true
class Color {
  r = 0
  g = 0
  b = 0
}
class Shader {
  slots: Slots
  constructor(options: { slots: Slots }) {
    this.slots = options.slots
  }
}
class Point {
  w = 0
}
interface Slot {
  value: number | Color | Point[] | null
}
interface Slots {
  [key: string]: Slot
}
interface Mixed {
  [name: string]: Slot
  count: { value: number }
  color: { value: Color | null }
  points: { value: Point[] }
}
interface Wrapped {
  mixed: Mixed
}
const store: Wrapped = { mixed: { count: { value: 0 }, color: { value: null }, points: { value: [new Point()] } } }
function spread(x: Wrapped): Slots {
  return new Shader({ slots: { ...x.mixed } }).slots
}
function readByName(s: Slots, k: string) {
  return s[k]! as { value: number }
}
function readColor(s: Slots, k: string) {
  return s[k]! as { value: Color }
}
const updates = new Map<number, typeof update>()
updates.set(1, update)
function update(x: Wrapped, n: number) {
  x.mixed.count.value = n
}
const aliases = spread(store)
aliases.color!.value = new Color()
updates.get(1)!(store, 3)
const throughWrapper = readByName(aliases, 'count').value === 3
function updateProjected(s: { count: { value: number } }, n: number) {
  s.count.value = n
}
const other = new Map<number, typeof updateProjected>()
other.set(1, updateProjected)
other.get(1)!(store.mixed, 4)
console.log(throughWrapper, readByName(aliases, 'count').value === 4, readColor(aliases, 'color').value instanceof Color)
