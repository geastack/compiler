// @ts-nocheck
function Ordinary() {
  throw new Error('ordinary body entered')
}
Ordinary.prototype.marker = 1

try {
  Ordinary.call()
} catch (error) {
  console.log(error.message)
}

try {
  Ordinary.apply()
} catch (error) {
  console.log(error.message)
}

try {
  new Ordinary()
} catch (error) {
  console.log(error.message)
}

//! expect: ordinary body entered
//! expect: ordinary body entered
//! expect: ordinary body entered
