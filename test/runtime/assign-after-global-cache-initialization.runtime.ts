//! expect: 2
export {}
declare global {
  var cacheProbe: Record<string, number> | undefined
}
function set(key: string) {
  ;(globalThis.cacheProbe ??= {})[key] = 1
}
set('hello')
function merge<T extends object>(target: T, source: T) {
  const into = target as Record<string, unknown>
  const from = source as Record<string, unknown>
  for (const key in from) if (Object.hasOwn(from, key)) into[key] = from[key]
}
const view = { x: 1 }
merge(view, { x: 3 })
Object.assign(view, { x: 2 })
console.log(view.x)
