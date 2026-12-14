function classify(kind: string, detail: string, skip: boolean): string {
  switch (kind) {
    case 'outer':
      if (skip) break
      switch (detail) {
        case 'match':
          return 'nested match'
        default:
          return 'nested default'
      }
    case 'mixed':
      switch (detail) {
        case 'escape':
          break
        default:
          return 'nested return'
      }
    case 'next':
      return 'next'
  }
  return 'after switch'
}

//! expect: nested match
console.log(classify('outer', 'match', false))
//! expect: nested default
console.log(classify('outer', 'other', false))
//! expect: next
console.log(classify('next', 'match', false))
//! expect: after switch
console.log(classify('outer', 'match', true))
//! expect: next
console.log(classify('mixed', 'escape', false))
//! expect: nested return
console.log(classify('mixed', 'other', false))
