//! expect: ABCDE success
//! expect: ABCDEFGHIJ success
export {}

function reads() {
  let sequence = 'A'
  const source: Record<string, string> = { ABCDE: 'success' }
  function base(value: string) {
    sequence = value + 'C'
    return source
  }
  function key(value: string) {
    sequence = value + 'E'
    return sequence
  }
  const { [key((sequence += 'D'))]: result } = base((sequence += 'B'))
  console.log(sequence, result)
}

function writes() {
  let sequence = 'A'
  const source: Record<string, string> = { ABCDEFGHIJ: 'success', result: '' }
  function base(value: string) {
    sequence = value + 'C'
    return source
  }
  function key(value: string): any {
    sequence = value + 'E'
    return undefined
  }
  function target(value: string) {
    sequence = value + 'G'
    return source
  }
  function fallback(value: string) {
    sequence = value + 'I'
    return source
  }
  ;({ [key((sequence += 'D'))]: target((sequence += 'F')).result = fallback((sequence += 'H'))[(sequence += 'J')]! } = base(
    (sequence += 'B')
  ))
  console.log(sequence, source.result)
}

reads()
writes()
