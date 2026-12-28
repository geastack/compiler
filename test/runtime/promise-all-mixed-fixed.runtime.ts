export {}
async function run() {
  const values = await Promise.all([42, Promise.resolve('second'), true])
  console.log(values[0], values[1], values[2])
  try {
    await Promise.all([42, Promise.reject('failed')])
    console.log('unexpected')
  } catch (reason) {
    console.log(reason)
  }
}
run()
//! expect: 42 second true
//! expect: failed
