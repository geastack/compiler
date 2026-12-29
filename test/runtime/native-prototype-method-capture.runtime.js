//! expect: instances true
//! expect: evaluations false
//! expect: captured 7 11 7

// Each class evaluation owns a fresh prototype and lexical environment.
// Instances from one evaluation share the method and its capture.
/** @param {number} amount */
function captured(amount) {
  class Local {
    method() {
      return amount
    }
  }
  const first = new Local()
  const second = new Local()
  return { first, second }
}
const a = captured(7)
const b = captured(11)
console.log('instances', a.first.method === a.second.method)
console.log('evaluations', a.first.method === b.first.method)
console.log('captured', a.first.method(), b.first.method(), a.second.method())
