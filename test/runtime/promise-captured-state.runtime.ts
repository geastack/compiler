export {}
function reader(pending: Promise<string>) {
  return async () => await pending
}
const original = Promise.resolve('kept')
const read = reader(original)
const alias = original
console.log(original === alias, original !== original.then())
read().then((v) => console.log(v))
//! expect: true true
//! expect: kept
