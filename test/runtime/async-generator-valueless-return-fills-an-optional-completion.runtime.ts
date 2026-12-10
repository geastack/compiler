// The `async function*` twin of
// `generator-valueless-return-fills-an-optional-completion`: an
// `AsyncGenerator<T, R | void>` that falls off its end, runs a bare `return`,
// or returns from a `try` whose `finally` awaits, settles its last `next()`
// with `undefined` through the absent value of its completion carrier.
//! expect: loop 0 1 2
//! expect: ticks 0:false undefined:true
//! expect: early a:false undefined:true
//! expect: late a:false done:true
//! expect: parked 1:false undefined:true | 1:false 5:true | cleanup cleanup
//! expect: thrown boom

async function steps(cursor: AsyncIterator<unknown, unknown, unknown>): Promise<string> {
  const out: string[] = []
  for (;;) {
    const step = await cursor.next()
    out.push(`${step.value}:${step.done}`)
    if (step.done) return out.join(' ')
  }
}

async function* ticks(n: number): AsyncGenerator<number, number | void, unknown> {
  for (let i = 0; i < n; i++) yield i
}

async function* early(stop: boolean): AsyncGenerator<string, string | void> {
  yield 'a'
  if (stop) return
  return 'done'
}

const log: string[] = []
async function cleanup(): Promise<void> {
  await null
  log.push('cleanup')
}

async function* parked(value: boolean): AsyncGenerator<number, number | void> {
  try {
    yield 1
    if (!value) return
    return 5
  } finally {
    await cleanup()
  }
}

async function* boom(): AsyncGenerator<number, number | void> {
  throw new Error('boom')
}

async function main(): Promise<void> {
  const seen: number[] = []
  for await (const value of ticks(3)) seen.push(value)
  console.log('loop', seen.join(' '))
  console.log('ticks', await steps(ticks(1)))
  console.log('early', await steps(early(true)))
  console.log('late', await steps(early(false)))
  console.log('parked', await steps(parked(false)), '|', await steps(parked(true)), '|', log.join(' '))
  try {
    await boom().next()
  } catch (e) {
    console.log('thrown', (e as Error).message)
  }
}

main()
