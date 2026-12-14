// @ts-nocheck
//! expect: constructor fields retained linked records
export {}

function Owner() {
  this.first = this.last = null
}

const owner = new Owner()
let cursor = null

function append() {
  const node = { value: null, next: null }
  if (cursor === null) owner.first = cursor = node
  else cursor = cursor.next = node
  owner.last = cursor
  return cursor
}

const first = append()
first.value = 7
const second = append()
second.value = 9
if (owner.first !== first || first.next !== second || owner.last !== second) throw new Error('shared state')

const state = { root: null }
function install(value) {
  state.root = value
}
install({ text: 'rendered' })
var saved = state.root
const text = null !== saved ? saved.text : null
if (text !== 'rendered') throw new Error('a stale narrowing lost the assigned record')

console.log('constructor fields retained linked records')
