//! expect: true
//! expect: 11
//! expect: 13

export {}
let total = 0

function motion(value: number) {
  const step = (amount: number) => {
    total = amount + value
  }
  step.data = { value }
  return step
}

function fitted(enabled: boolean) {
  let animate: ReturnType<typeof motion> | undefined
  if (enabled) animate = motion(11)
  return animate
}

async function outfitted(enabled: boolean) {
  return fitted(enabled)
}

async function check() {
  const ready = await outfitted(true)
  const absent = await outfitted(false)
  console.log(absent?.data.value === undefined)
  console.log(ready?.data.value)
  absent?.(1)
  ready?.(2)
  console.log(total)
}

check()
