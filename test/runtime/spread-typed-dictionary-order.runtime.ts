//! expect: 12 lit,ok,tint,amount
class Vec {
  x = 0
}
interface Slot {
  value: number | boolean | Vec
}
function combine(lighting: Record<string, Slot>) {
  const printed = { amount: { value: 0 } }
  const all: Record<string, Slot> = { ...lighting, ok: { value: false }, tint: { value: new Vec() }, ...printed }
  printed.amount.value = 12
  return all
}
const all = combine({ lit: { value: true } })
const result = all.amount!.value
console.log(typeof result === 'number' ? result : 0, Object.keys(all).join(','))
