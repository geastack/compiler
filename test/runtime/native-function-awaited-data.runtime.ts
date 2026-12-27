//! expect: true
//! expect: 3
//! expect: 7

export {}
let amount = 0

function job(initial: number) {
  const run = (change: number) => {
    amount = initial + change
  }
  run.info = { initial }
  return run
}

async function prepare(enabled: boolean) {
  return enabled ? job(3) : undefined
}

async function check() {
  const absent = await prepare(false)
  const ready = await prepare(true)
  console.log(absent === undefined)
  if (ready) {
    console.log(ready.info.initial)
    ready(4)
  }
  console.log(amount)
}

check()
