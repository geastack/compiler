//! expect: 8 8 7
//! expect: 9 true
class Color {
  r = 0
  g = 0
  b = 0
}
class Point {
  x = 0
  y = 0
}
class Texture {
  image = ''
}
type Value = string | number | boolean | Color | Point | Texture | Float32Array | Color[] | Point[] | number[] | null | undefined
interface Slot<T = Value> {
  value: T
}
const lamp = { value: new Color() },
  count = { value: 0 },
  at = { value: [new Point()] },
  img = { value: new Texture() },
  flag = { value: false }
const uniforms = { lamp, count, at, img, flag }
const shared: Record<string, Slot> = {}
Object.assign(shared, uniforms)
function update(n: number) {
  count.value = n
  const rgb = ['r', 'g', 'b'] as const
  rgb.forEach((c, i) => {
    lamp.value[c] = i + n
  })
  at.value[0]!.x = n
  console.log(count.value + 1, lamp.value.g, at.value[0]!.x)
}
update(7)
shared.count!.value = 9
shared.flag!.value = true
console.log(count.value, flag.value)
