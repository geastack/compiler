//! expect: true true false false
//! expect: true true
//! emitted-lacks: gea::Value::box
export {}

function replace(writable: boolean) {
  const item = { enabled: true }
  Object.defineProperty(item, 'enabled', { writable })
  let rejected = false
  try {
    item.enabled = false
  } catch {
    rejected = true
  }
  return [item.enabled, rejected]
}

function remove(configurable: boolean) {
  const item: { enabled?: boolean } = { enabled: true }
  Object.defineProperty(item, 'enabled', { configurable })
  try {
    delete item.enabled
  } catch {}
  return item.enabled
}
const denied = replace(false)
const allowed = replace(true)
console.log(denied[0], denied[1], allowed[0], allowed[1])
console.log(remove(true) === undefined, remove(false))
