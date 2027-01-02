//! expect: 8
//! expect: 11
class Vec {
  x = 0
}
interface Slot {
  value: number | Vec[]
}
function read(slots: Record<string, Slot>) {
  return slots['count']?.value
}
function createLights() {
  const uniforms = { count: { value: 0 }, at: { value: [new Vec()] } }
  return {
    uniforms,
    update(n: number) {
      uniforms.count.value = n
      uniforms.at.value[0]!.x = n
    }
  }
}
const lights = createLights()
function retain(slots: Record<string, Slot>) {
  return slots
}
const kept = retain(lights.uniforms)
lights.update(8)
const result = read(kept)
console.log(typeof result === 'number' ? result : -1)
kept.count!.value = 11
console.log(lights.uniforms.count.value)
