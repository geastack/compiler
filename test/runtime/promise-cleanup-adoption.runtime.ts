export {}
async function run() {
  const values: string[] = []
  const saved = Promise.resolve('ok').finally(async () => {
    await Promise.resolve()
    values.push('cleanup')
  })
  console.log(await saved, values.join(' '))
  try {
    await Promise.reject('original').finally(() => Promise.reject('replacement') as any)
  } catch (reason) {
    console.log(reason)
  }
  const rejected = new Promise<string>((resolve) => {
    const settle: (data: any) => void = resolve
    settle(Promise.reject('forwarded'))
  })
  try {
    await rejected
  } catch (reason) {
    console.log(reason)
  }
}
run()
//! expect: ok cleanup
//! expect: replacement
//! expect: forwarded
