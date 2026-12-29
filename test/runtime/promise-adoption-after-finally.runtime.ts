export {}
const log: string[] = []
async function value() {
  log.push('value')
  return 42
}
async function cleanup() {
  log.push('cleanup')
  await Promise.resolve()
  log.push('done')
}
async function choose(replace: boolean) {
  try {
    try {
      return value()
    } finally {
      await cleanup()
    }
  } finally {
    await Promise.resolve()
    if (replace) return 7
  }
}
async function run() {
  console.log(await choose(false), log.join(' '))
  log.length = 0
  console.log(await choose(true), log.join(' '))
}
run()
//! expect: 42 value cleanup done
//! expect: 7 value cleanup done
