export {}

let count = 0
function argument() {
  return ++count
}
console.assert(true, 'silent', argument())
console.assert(false)
console.assert(false, 'message %s', argument())
console.assert(false, 'message %%s', 'info')
console.trace()
console.trace('Hello %s', 'there')
console.trace('Hello %%s', 'there')
console.log(count)
