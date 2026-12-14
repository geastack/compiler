// @ts-nocheck
//! expect: borrowed true false 1
//! expect: borrowed nullish true
//! expect: config true false true false
//! expect: nullable config true
//! emitted-has: gea::dictionary::hasOwnDocumentField
//! emitted-has: gea::nativeDynamicHas
export {}

let coercions = 0
const key = JSON.parse('{}')
key.toString = function () {
  coercions++
  return 'flag'
}
/** @type {Record<string, boolean | undefined>} */
const table = { flag: true }
const hasOwn = Object.prototype.hasOwnProperty

/**
 * @param {Record<string, boolean | undefined> | undefined} receiver
 */
function containsBorrowed(receiver, candidate) {
  return hasOwn.call(receiver, candidate)
}

console.log('borrowed', containsBorrowed(table, key), containsBorrowed(table, JSON.parse('"other"')), coercions)
try {
  containsBorrowed(undefined, key)
} catch (error) {
  console.log('borrowed nullish', error instanceof TypeError && coercions === 2)
}

/**
 * @param {{ enabled: boolean } | { text: string } | undefined} config
 */
function configContains(config, candidate) {
  return hasOwn.call(config, candidate)
}

const enabled = { enabled: false }
const text = { text: 'ready' }
console.log(
  'config',
  configContains(enabled, 'enabled'),
  configContains(text, 'enabled'),
  configContains(text, 'text'),
  configContains(enabled, 'toString')
)
try {
  configContains(undefined, key)
} catch (error) {
  console.log('nullable config', error instanceof TypeError && coercions === 3)
}
