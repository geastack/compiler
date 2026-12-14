function perform(enabled: boolean): string {
  let result = ''
  if (enabled) {
    try {
      work: {
        try {
          result += 'work '
          break work
        } finally {
          result += 'inner '
        }
        result += 'unreachable '
      }
    } finally {
      result += 'outer '
    }
  }
  return result + 'done'
}

console.log(perform(true))
console.log(perform(false))
//! expect: work inner outer done
//! expect: done
