//! expect: 4
//! expect: 4
//! expect: true
class Color {
  r = 0
}
interface Slot {
  value: number | Color | boolean | number[] | Float32Array
  tag?: number
}
const uniforms = {
  sun: { value: 4 },
  tint: { value: new Color() },
  flag: { value: false },
  weights: { value: [1] },
  pixels: { value: new Float32Array(2) }
}
const lights: Record<string, Slot> = { ...uniforms }
function read(slots: typeof uniforms) {
  console.log(slots.sun.value)
}
function project(s: Slot) {
  return s as { value: number }
}
read(uniforms)
console.log(project(lights.sun!).value)
console.log(lights.sun === uniforms.sun)
