// @ts-nocheck

export {}

;(() => {
  const work = []
  let writeAt = 0

  function append(receiver, item, spare, mask) {
    work[writeAt++] = receiver
    work[writeAt++] = item
    work[writeAt++] = spare
    work[writeAt++] = mask
  }

  function apply(receiver, mask) {
    receiver.bits |= mask
  }

  function drain() {
    for (let end = writeAt, i = (writeAt = 0); i < end;) {
      const receiver = work[i]
      work[i++] = null
      const item = work[i]
      work[i++] = null
      const spare = work[i]
      work[i++] = null
      const mask = work[i]
      work[i++] = null
      if (receiver !== null && mask !== 0) apply(receiver, mask)
      if (item !== null) console.log(item.order)
    }
  }

  const receiver = { bits: 2 }
  append(receiver, { order: 4 }, null, 8)
  drain()
  console.log(receiver.bits)
})()
//! expect: 4
//! expect: 10
