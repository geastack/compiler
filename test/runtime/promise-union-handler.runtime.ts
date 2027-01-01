class Asset {
  value = 1
}
function load() {
  return Promise.resolve(new Asset())
}
function make(available: boolean) {
  const request = available ? Promise.all([load(), load(), load()]).then(([a, b, c]) => ({ a, b, c })) : Promise.resolve(null)
  request.catch(() => console.log('rejected'))
  return { request }
}
async function run() {
  console.log((await make(true).request)?.a.value)
  console.log(await make(false).request)
  await recover(false)
}
async function recover(ok: boolean) {
  const task = ok ? Promise.resolve(new Asset()) : Promise.reject<null>('missing')
  task.catch(() => console.log('handled'))
  await Promise.resolve(0)
}
run()
//! expect: 1
//! expect: null
//! expect: handled
