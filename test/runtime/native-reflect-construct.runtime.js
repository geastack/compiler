// @ts-nocheck
export {}

function Rejecting() {
  throw new Error('ordinary constructor entered')
}
Rejecting.prototype.marker = 1

try {
  Reflect.construct(Rejecting, [])
} catch (error) {
  console.log(error.message)
}

class Box {
  /** @param {number} value */
  constructor(value) {
    this.value = value
  }
}

function argument() {
  console.log('argument evaluated')
  return 7
}

console.log(Reflect.construct(Box, [argument()]).value)

{
  const Reflect = {
    construct() {
      return 8
    }
  }
  console.log(Reflect.construct(Box, []))
}

function Main() {
  this.value = 7
}
Main.prototype.primary = 'primary'
function Alternate() {}
Alternate.prototype.alternate = 'alternate'
const child = Reflect.construct(Main, [], Alternate)
console.log(child.value, 'alternate' in child, 'primary' in child)
const ordinary = new Main()
console.log('primary' in ordinary, Object.hasOwn(ordinary, 'primary'))

function Captured() {
  this.count = 1
  console.log('captured constructor')
}
function read() {
  console.log('captured ordinary call')
  return 2
}
function invoke(fn, construct) {
  if (!fn) return
  const callback = {
    run: function () {
      if (construct) Reflect.construct(fn, [], Alternate)
      else fn()
    }
  }
  callback.run()
}
invoke(Captured, true)
invoke(read, false)

//! expect: ordinary constructor entered
//! expect: argument evaluated
//! expect: 7
//! expect: 8
//! expect: 7 true false
//! expect: true false
//! expect: captured constructor
//! expect: captured ordinary call
