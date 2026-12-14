// @ts-nocheck
function key() {
  console.log('key')
  return {
    toString() {
      console.log('coercion')
      return 'field'
    }
  }
}

function value() {
  console.log('value')
  return { typed: true }
}

try {
  null[key()] = value()
} catch (error) {
  console.log(error instanceof TypeError)
}

try {
  undefined[key()]
} catch (error) {
  console.log(error instanceof TypeError)
}

//! expect: key
//! expect: value
//! expect: true
//! expect: key
//! expect: true
