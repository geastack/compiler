async function checkAllSettled(): Promise<void> {
  const delayed = Promise.resolve(0).then(() => 7)
  const inputs: Promise<number>[] = [delayed, Promise.reject<number>('bad'), Promise.resolve(9)]
  const outcomes = await Promise.allSettled(inputs)
  for (const outcome of outcomes) {
    if (outcome.status === 'fulfilled') console.log(outcome.status, outcome.value)
    else console.log(outcome.status, outcome.reason)
  }
  const empty: Promise<number>[] = []
  console.log((await Promise.allSettled(empty)).length)
  const pair = await Promise.allSettled([Promise.resolve(2), Promise.reject<number>('bad')])
  console.log(pair[0].status, pair[1].status)
  const mixed = await Promise.allSettled([Promise.resolve(3), Promise.resolve('ready')])
  if (mixed[0].status === 'fulfilled' && mixed[1].status === 'fulfilled') {
    console.log(mixed[0].value + 1, mixed[1].value.toUpperCase())
  }
}

void checkAllSettled()
