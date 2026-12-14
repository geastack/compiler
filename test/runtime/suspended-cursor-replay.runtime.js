export {}

const stack = []
let index = -1

function push(cursor, value) {
  index++
  stack[index] = cursor.value
  cursor.value = value
}

function pop(cursor) {
  if (index >= 0) {
    cursor.value = stack[index]
    stack[index] = null
    index--
  }
}

function createCursor(initial) {
  return { value: initial }
}

const initialRoot = { nodeType: 9 }
const root = createCursor(null)
const context = createCursor(7)
let suspended = false

function resume() {
  if (!suspended) return
  suspended = false
  pop(root)
  pop(context)
  console.log(typeof root.value, typeof context.value)
  console.log(Object.is(root.value, 7), Object.is(context.value, initialRoot))
}

Promise.resolve().then(resume.bind(null))
push(root, initialRoot)
push(root, { nodeType: 1 })
push(context, 2)
suspended = true

//! expect: number object
//! expect: true true
