//! expect: bar
//! expect: undefined
//! expect: 0

export {}

function read(run: boolean) {
  let result
  const obj = {
    foo() {
      result = 'bar'
    }
  }
  if (run) obj?.foo()
  return result
}
function zero() {
  let result
  function write() {
    result = 0
  }
  write()
  return result
}
console.log(read(true))
console.log(read(false))
console.log(zero())
