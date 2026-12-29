export {}
let log = ''
function pending(replace: boolean) {
  try {
    log += 'T'
    return 'original'
  } finally {
    log += 'F'
    if (replace) return 'replacement'
  }
}
function overrideThrow() {
  try {
    throw 'failure'
  } finally {
    return 'recovered'
  }
}
function nested() {
  try {
    try {
    } finally {
      log += 'I'
      return 'inner'
    }
  } finally {
    log += 'O'
    return 'outer'
  }
}
console.log(pending(false), pending(true), overrideThrow(), nested(), log)
//! expect: original replacement recovered outer TFTFIO
