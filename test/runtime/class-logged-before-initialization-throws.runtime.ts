//! expect: ReferenceError
//! expect: [class C]

function key(): 'm' {
  try {
    console.log(C)
  } catch (error) {
    console.log((error as Error).name)
  }
  return 'm'
}
class C {
  [key()]() {}
}
console.log(C)
