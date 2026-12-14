//! expect: true false 1
//! expect: nullish true
//! emitted-has: gea::dictionary::hasOwnDocumentField

let coercions = 0
const key: any = {
  toString() {
    coercions++
    return 'flag'
  }
}
const table: Record<string, boolean> = { flag: true }

function contains(receiver: Record<string, boolean> | undefined, candidate: any): boolean {
  return Object.hasOwn(receiver!, candidate)
}

console.log(contains(table, key), contains(table, Symbol('flag')), coercions)
try {
  contains(undefined, key)
} catch (error) {
  console.log('nullish', error instanceof TypeError && coercions === 1)
}
