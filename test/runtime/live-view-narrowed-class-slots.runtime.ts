//! expect: 1 2 3
class Color {
  r = 0
  g = 0
  b = 0
}
class Point {
  x = 0
  y = 0
}
interface Slot {
  value: number | Color | Point
}
const sun = { value: 0 },
  tint = { value: new Color() },
  center = { value: new Point() }
const lamps: Record<string, Slot> = { sun, tint, center }
function update() {
  sun.value = 1
  tint.value.r = 2
  center.value.x = 3
}
function read(s: Slot) {
  return typeof s.value === 'number' ? s.value : s.value instanceof Color ? s.value.r : s.value.x
}
update()
console.log(read(lamps.sun!), read(lamps.tint!), read(lamps.center!))
