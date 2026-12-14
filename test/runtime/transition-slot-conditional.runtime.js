// @ts-nocheck

export {}

const internals = { T: null }

function transition(scope) {
  const previous = internals.T
  const next = {}
  next.types = previous !== null ? previous.types : null
  internals.T = next
  try {
    scope()
  } finally {
    internals.T = previous
  }
}

transition(() => {
  transition(() => console.log('nested', internals.T.types === null))
})
console.log('restored', internals.T === null)
//! expect: nested true
//! expect: restored true
