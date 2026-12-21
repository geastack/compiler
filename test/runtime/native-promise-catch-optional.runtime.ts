export {}
function recover(handler?: (reason: unknown) => number) {
  return Promise.reject<number>(new Error('same')).catch(handler)
}
function notify(handler?: (reason: unknown) => void) {
  Promise.reject<void>(new Error('notice')).catch(handler)
}
async function run() {
  try {
    await recover()
  } catch (reason) {
    console.log(reason instanceof Error ? reason.message : 'wrong')
  }
  console.log(await recover(() => 32))
  notify((reason) => console.log(reason instanceof Error ? reason.message : 'wrong'))
}
void run()
//! expect: same
//! expect: 32
//! expect: notice
