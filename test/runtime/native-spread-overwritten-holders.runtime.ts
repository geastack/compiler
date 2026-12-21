// Dictionary entries may reach the sidecar, but a later property replaces
// the same-named entry without installing a view of its old value.
//! expect: false 1 true
//! expect: lamp,reflections,shade
//! expect: 1 false
//! expect: 2 false
export {}

interface Uniforms {
  [name: string]: { value: number | boolean | number[] }
}
interface WaterUniforms extends Uniforms {
  reflections: { value: boolean }
}

function waterUniforms(lighting: Uniforms): WaterUniforms {
  return { ...lighting, reflections: { value: true } }
}

const source = { lamp: { value: 1 }, reflections: { value: [1] }, shade: { value: [2] } }
const lighting: Uniforms = { ...source }
const water = waterUniforms(lighting)
water.reflections.value = false
console.log(water.reflections.value, source.reflections.value[0], water.shade === lighting.shade)
console.log(Object.keys(water).join(','))

let reads = 0
const fromAccessor = {
  get reflections() {
    reads++
    return { value: [3] }
  }
}
const replacement = { ...fromAccessor, reflections: { value: false } }
console.log(reads, replacement.reflections.value)

interface Output {
  [name: string]: unknown
  reflections: boolean
}
function replace(source: Record<string, unknown>): Output {
  return { ...source, reflections: false }
}
const viaAlias = replace(fromAccessor)
console.log(reads, viaAlias.reflections)
