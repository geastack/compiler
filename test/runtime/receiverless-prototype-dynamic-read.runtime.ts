//! expect: function
//! expect: ready
//! expect: true
//! expect: patched

class Status {
  state(this: void): string {
    return 'ready'
  }
}

function patch(target: any, key: string): void {
  const method = target[key]
  console.log(typeof method)
  console.log(method())
  method.label = 'patched'
}

function compare(target: any, key: string, method: any): void {
  console.log(target[key] === method)
  console.log(method.label)
}

const first = new Status()
const second = new Status()
patch(first, 'state')
compare(first, 'state', second.state)
