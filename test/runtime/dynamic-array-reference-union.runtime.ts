//! expect: true 42
export {}
class Shared {
  shared = 10
}
class Direct {
  direct = 42
}
const data = JSON.parse('{}')
const values: (Shared | Direct)[] = [new Shared()]
data.values = values
const next = new Direct()
for (const [k] of data.values.entries()) data.values[k] = next
const item = values[0]!
console.log(item === next, item instanceof Direct ? item.direct : item.shared)
//! expect: true 10
const original = new Shared()
data.values[0] = original
const replaced = values[0]!
console.log(replaced === original, replaced instanceof Shared ? replaced.shared : replaced.direct)
