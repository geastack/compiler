//! expect: 1 true
//! expect: 4
//! expect: true
export {}
interface Extras {
  settings?: Record<string, number>
  fixture?: number
  detail?: boolean
}
class Material {
  userData: Extras = {}
}
function copy<T extends object, U extends T = T>(target: T, source: U | null) {
  if (source === null) return
  const into = target as Record<string, unknown>
  const from = source as Record<string, unknown>
  for (const key in from) if (Object.hasOwn(from, key)) into[key] = from[key]
}
function extras<T extends object, U extends T = T>(m: { userData: T }, def: { extras?: U }) {
  if (def.extras !== undefined) copy(m.userData, def.extras)
}
const m = new Material()
const def: { extras?: { settings?: Record<string, number> } } = { extras: { settings: { x: 1 } } }
extras(m, def)
console.log(m.userData.settings?.x, m.userData.settings === def.extras?.settings)
m.userData.fixture = 4
extras(m, { extras: { detail: true } })
console.log(m.userData.fixture)
interface AnimationData {}
const animation: AnimationData = {}
const properties: AnimationData = { loop: true }
copy(animation, properties)
console.log(Object.hasOwn(animation, 'loop'))
