// @ts-nocheck
const shared = { H: null }

function mount(initialState) {
  const hook = { value: null }
  if (typeof initialState === 'function') initialState = initialState()
  hook.value = initialState
  return hook
}

const mounted = {
  useState(value) {
    return mount(value)
  }
}
const updated = {
  useState() {
    return { value: 8 }
  }
}

function useState(value) {
  return shared.H.useState(value)
}

shared.H = mounted
//! expect: 0
console.log(useState(0).value)
//! expect: undefined
console.log(useState().value)
shared.H = updated
//! expect: 8
console.log(useState(1).value)

export {}
