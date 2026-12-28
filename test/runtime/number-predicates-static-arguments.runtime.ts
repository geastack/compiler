//! expect: false true true true
//! expect: false false false false
//! expect: false false false false
//! expect: true false false true
//! expect: false 1
//! expect: false true
//! emitted-lacks: gea::Value::box

console.log(Number.isNaN(-1 as any), Number.isFinite(0 as any), Number.isInteger(1 as any), Number.isSafeInteger(-2))
console.log(Number.isNaN('foo' as any), Number.isFinite('1' as any), Number.isInteger(true as any), Number.isSafeInteger(false))
console.log(Number.isNaN({} as any), Number.isFinite([1]), Number.isInteger(1.5), Number.isSafeInteger(Infinity))

function finite(value: string | number) {
  return Number.isFinite(value)
}
function integer(value?: number) {
  return Number.isInteger(value)
}
console.log(finite(1), finite('1'), integer(), integer(2))

let calls = 0
function text() {
  calls++
  return '7'
}
console.log(Number.isInteger(text()), calls)

const integerText: (x: string) => boolean = Number.isInteger
const finiteNumber: (x: number) => boolean = Number.isFinite
console.log(integerText('2'), finiteNumber(3))
