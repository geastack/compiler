//! expect: 4 true true
class Color {
  r = 0
  g = 0
  b = 0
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
function lamps() {
  const p = [new Point()]
  const uniforms = { gain: { value: 0 }, bodyCount: { value: 0 }, bodyFrom: { value: p }, bodyTo: { value: p } }
  return { uniforms }
}
function set(u: { bodyCount: { value: number }; bodyFrom: { value: Point[] }; bodyTo: { value: Point[] } }) {
  return function (n: number) {
    u.bodyFrom.value[0]!.w = n
    u.bodyTo.value[0]!.w = n + 1
    u.bodyCount.value = n
  }
}
function readByName(s: Slots, k: string) {
  return s[k]! as { value: number }
}
function readColor(s: Slots, k: string) {
  return s[k]! as { value: Color }
}
class Renderer {
  lamps: ReturnType<typeof lamps> = lamps()
  next = set(this.lamps.uniforms)
}
const renderer = new Renderer()
function pass(u: Slots) {
  return u
}
function deferred(lighting: ReturnType<typeof lamps>['uniforms']) {
  return pass({ bodyCount: lighting.bodyCount, bodyFrom: lighting.bodyFrom, bodyTo: lighting.bodyTo })
}
const mixed = deferred(renderer.lamps.uniforms)
const hidden = new Map<number, typeof set>()
hidden.set(1, set)
const mutation = hidden.get(1)!(renderer.lamps.uniforms)
const other = new Map<string, Slot>()
const color: { value: Color } = { value: new Color() }
other.set('color', color)
Object.assign(mixed, { color: other.get('color')! })
mutation(3)
console.log(
  renderer.lamps.uniforms.bodyTo.value[0]!.w,
  readByName(mixed, 'bodyCount').value === 3,
  readColor(mixed, 'color').value instanceof Color
)
