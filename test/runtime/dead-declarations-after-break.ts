//! expect: 0 1 a ok

function stopped() {
  let first = -1
  for (let i = 0; i < 10; i++) {
    first = i
    break
    const unused = 8
  }
  let item = -1
  for (const n of [1, 2, 4]) {
    item = n
    break
    const unused = 8
  }
  let key = ''
  for (const k in { a: 5, b: 8 }) {
    key = k
    break
    const unused = 8
  }
  let result = 'pending'
  switch (key) {
    case 'b':
      result = 'unexpected'
      break
      let ignored = 4
    case 'a':
      result = 'ok'
      break
      let neverReached = 6
  }
  console.log(first, item, key, result)
}
stopped()
