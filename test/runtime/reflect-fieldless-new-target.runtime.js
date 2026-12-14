//! expect: standalone 1
//! expect: target 1 fake 0
// @ts-nocheck
export {}

let standaloneCalls = 0
function Standalone() {
  standaloneCalls++
  throw Error('control')
}
try {
  Reflect.construct(Standalone, [])
} catch (error) {
  console.log('standalone', standaloneCalls)
}

let targetCalls = 0
let fakeCalls = 0
function Target(increment) {
  targetCalls += increment
}
function Fake() {
  fakeCalls++
  throw Error('this body is not the reflected target')
}
Reflect.construct(Target, [1], Fake)
console.log('target', targetCalls, 'fake', fakeCalls)
