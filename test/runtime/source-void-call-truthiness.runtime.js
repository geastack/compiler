let calls = 0
function recordCall() {
  ++calls
}

const holder = { check: recordCall }
if (holder.check()) throw new Error('A normal return should yield undefined')
const result = holder.check()
if (result) throw new Error('The stored result should be undefined')
if (holder.check.call(holder)) throw new Error('Call should preserve the normal result')
if (holder.check.apply(holder, [])) throw new Error('Apply should preserve the normal result')
console.log(calls)

function noResult() {
  return undefined
}
function rendered() {
  return true
}

/** @type {{dispatcher: {check: () => boolean | undefined}}} */
const shared = { dispatcher: { check: noResult } }
const previous = shared.dispatcher
shared.dispatcher = { check: rendered }
console.log(shared.dispatcher.check(), previous.check())

//! expect: 4
//! expect: true undefined
