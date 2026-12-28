//! expect: 3 1 undefined
//! emitted-lacks: installNativeDescriptorGetter
//! emitted-lacks: installNativeDescriptorSetter
export {}

const target: any = {}
let caught = 0
let evaluated = 0
function data(): boolean {
  evaluated++
  return false
}
try {
  Object.defineProperty(target, 'x', { value: data(), get: () => true })
} catch {
  caught++
}
try {
  Object.defineProperty(target, 'x', { writable: false, get: () => false })
} catch {
  caught++
}
try {
  Object.defineProperty(target, 'x', { value: true, set: (value) => {} })
} catch {
  caught++
}
console.log(caught, evaluated, typeof target.x)
