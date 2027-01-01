//! expect: true 1 3
class Color {
  r = 0
  g = 0
  b = 0
}
class Point {
  w = 0
}
interface Slot {
  value: number | Color | Point[] | string | null | undefined
}
export const tint = { value: new Color() }
export const count = { value: 1 }
export const points = { value: Array.from({ length: 6 }, () => new Point()) }
export function write(slot: Slot, next: Slot) {
  slot.value = next.value
}
const all = new Map<number, Slot>()
all.set(1, count)
all.set(2, tint)
all.set(3, points)
function update(k: number) {
  const rgb = ['r', 'g', 'b'] as const
  rgb.forEach((c, i) => {
    tint.value[c] = k + i
  })
  const point = points.value[3 * k + 2]!
  point.w = 3
  console.log(count.value > 0, tint.value.r, point.w)
}
update(1)
