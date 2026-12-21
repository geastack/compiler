// Different promise payloads occupy distinct positions in a fixed tuple.
async function checkFixedTuple(): Promise<void> {
  const ready = await Promise.all([Promise.resolve(2), Promise.resolve('ready')] as const)
  console.log(ready[0] + 1, ready[1].toUpperCase())
  const order: string[] = []
  const first = Promise.resolve(0)
    .then(() => 41)
    .then((value) => {
      order.push('first')
      return value
    })
  const second = Promise.resolve('second').then((value) => {
    order.push(value)
    return value
  })
  const pair = await Promise.all([first, second] as const)
  console.log(pair[0] + 1, pair[1], order.join(','))
  const slow = Promise.resolve(0)
    .then(() => 1)
    .then((): number => {
      throw new Error('later')
    })
  const quick = Promise.reject<string>(new Error('first failure'))
  try {
    const values = await Promise.all([slow, quick] as const)
    console.log(values[0], values[1])
  } catch (error) {
    console.log(error instanceof Error ? error.message : 'unexpected')
  }
}

void checkFixedTuple()

//! expect: 3 READY
//! expect: 42 second second,first
//! expect: first failure
