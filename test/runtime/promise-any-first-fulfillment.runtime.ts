export {}
async function run() {
  const inputs = [Promise.reject<number>('bad'), Promise.resolve(3)]
  console.log(await Promise.any(inputs))
  console.log(await Promise.any([Promise.reject('bad'), 'ready']))
  try {
    await Promise.any([Promise.reject<number>('a'), Promise.reject<number>('b')])
  } catch (reason: any) {
    console.log(reason.name, reason.errors[0], reason.errors[1])
  }
  console.log((await Promise.allSettled([])).length)
}
run()
//! expect: 3
//! expect: ready
//! expect: AggregateError a b
//! expect: 0
