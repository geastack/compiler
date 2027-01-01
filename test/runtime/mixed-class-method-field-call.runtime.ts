//! expect: 15 true
//! expect: 25 false
//! expect: 35 false
class Immediate {
  bias = 10
  push(n: number, final?: boolean) {
    console.log(this.bias + n, final)
  }
}
class Deferred {
  bias = 20
  declare push: (n: number, final?: boolean) => void
  constructor() {
    this.push = (n, f) => console.log(n + this.bias, f)
  }
}
class Lazy {
  bias = 30
  push = (n: number, final?: boolean) => console.log(n + this.bias, final)
}
class Stream {
  stream: Immediate | Deferred | Lazy
  constructor(stream: Immediate | Deferred | Lazy) {
    this.stream = stream
  }
  push(n: number, final: boolean) {
    this.stream.push(n, final)
  }
}
new Stream(new Immediate()).push(5, true)
new Stream(new Deferred()).push(5, false)
new Stream(new Lazy()).push(5, false)
