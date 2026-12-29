//! expect: 1 undefined 1
//! expect: true true
//! expect: true true
//! emitted-has: gea::Optional<gea::CallableObject<
// Evaluating arguments can clear the method and its receiver after the
// optional chain has saved the callee. Clearing still leaves an own key.
function invokeSaved() {
  let i = 0
  let obj: any = {
    foo(v: any) {
      return v
    }
  }
  function bar() {
    if (obj) obj.foo = undefined
    obj = undefined
    return 1
  }
  const result = obj?.foo(bar(), i++)
  console.log(result, obj, i)
}
invokeSaved()

const holder: any = {
  read() {
    return 7
  }
}
holder['read'] = void 0
console.log('read' in holder, holder.read === undefined)
const other: any = {
  run() {
    return 9
  }
}
other.run = null
console.log('run' in other, other.run === null)
