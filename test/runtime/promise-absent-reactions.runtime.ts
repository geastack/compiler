export {}
const source = Promise.resolve(7)
const forwarded = source.then().catch(undefined).finally()
console.log(source === forwarded)
forwarded.then((v) => console.log('value', v))
Promise.reject('failure')
  .then(undefined, null)
  .finally(undefined)
  .catch((e) => console.log('reason', e))
Promise.resolve()
  .then()
  .then(() => console.log('void'))
console.log('sync')
//! expect: false
//! expect: sync
//! expect: void
//! expect: reason failure
//! expect: value 7
