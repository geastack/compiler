// An object literal's `get toJSON()` answers SerializeJSONProperty (ECMA-262
// 25.5.2.2) with the function it returns, at the top level, under a member
// and as an element. No operation writes that key, so only the literal's own
// accessor tells the compiler the writer must ask. Expected lines are node's
// output.
const hooked = {
  n: 1,
  get toJSON() {
    return () => 'from getter'
  }
}
console.log('root', JSON.stringify(hooked))
console.log('member', JSON.stringify({ inner: hooked }))
console.log('element', JSON.stringify([hooked]))
//! expect: root "from getter"
//! expect: member {"inner":"from getter"}
//! expect: element ["from getter"]
