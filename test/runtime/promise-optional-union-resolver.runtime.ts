export {}
type Data = string | number | boolean | null
function load(data: Data | Promise<Data>): Promise<Data> {
  const source = { data }
  return new Promise<Data>((resolve) => resolve(source.data))
}
function receive(onLoad: (data: Data) => void) {
  void Promise.resolve(0).then(() => onLoad('ready'))
}
function request(fail: boolean): Promise<Data> {
  return new Promise<Data>((resolve, reject) => {
    if (fail) reject(new Error('rejected'))
    else receive(resolve)
  })
}
async function check() {
  console.log(await load(4), await load('text'), await load(false), await load(null))
  const pending = Promise.resolve(0).then((): Data => 'later')
  console.log(await load(pending))
  try {
    await load(Promise.reject<Data>(new Error('failed')))
  } catch (reason) {
    console.log(reason instanceof Error && reason.message)
  }
  console.log(await request(false))
  try {
    await request(true)
  } catch (reason) {
    console.log(reason instanceof Error && reason.message)
  }
}
void check()
//! expect: 4 text false null
//! expect: later
//! expect: failed
//! expect: ready
//! expect: rejected
