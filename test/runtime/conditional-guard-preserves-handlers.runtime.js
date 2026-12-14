// @ts-nocheck
export {}

function probe() {
  console.log('guard')
  return 3
}

try {
  if (probe() === 4) {
    try {
      console.log(Reflect.ownKeys(null).length)
    } finally {
      console.log('unreachable cleanup')
    }
  }
  throw new Error('handled')
} catch (error) {
  console.log(error.message)
} finally {
  console.log('cleanup')
}

//! expect: guard
//! expect: handled
//! expect: cleanup
