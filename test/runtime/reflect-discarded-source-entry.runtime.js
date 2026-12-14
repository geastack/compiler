//! expect: body 1 alternate 0
//! expect: caught ordinary target
// @ts-nocheck
export {}

let calls = 0
let alternateCalls = 0

function Target() {
  calls++
  if (calls === 2) throw Error('ordinary target')
  return { calls }
}

function Alternate() {
  alternateCalls++
}

function execute(target) {
  Reflect.construct(target, [], Alternate)
}

execute(Target)
console.log('body', calls, 'alternate', alternateCalls)
try {
  execute(Target)
} catch (error) {
  console.log('caught', error.message)
}
