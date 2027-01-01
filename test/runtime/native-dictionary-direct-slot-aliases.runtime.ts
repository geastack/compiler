//! expect: true
//! expect: 2 true 1 3
class Color {
  r = 0
  g = 0
  b = 0
}
class Point {
  w = 0
}
interface Slot {
  value: number | Color | Point[]
}
interface Slots {
  [key: string]: Slot
}
const group: Slots = {}
const color: { value: Color } = { value: new Color() },
  count = { value: 1 },
  points = { value: [new Point()] }
function asCount(s: Slot) {
  return s as { value: number }
}
function set(v: { value: number }, n: number) {
  v.value = n
}
function getByName(u: Slots, key: string) {
  return asCount(u[key]!)
}
function publish(key: string) {
  group[key] = color
}
publish('color')
console.log(group.color === color)
group.count = count
group.points = points
const setters = new Map<number, typeof set>()
setters.set(1, set)
setters.get(1)!(count, 2)
const rgb = ['r', 'g', 'b'] as const
rgb.forEach((c, i) => {
  color.value[c] = i + 1
})
const p = points.value[0]!
p.w = 3
console.log(getByName(group, 'count').value, count.value > 0, color.value.r, p.w)
