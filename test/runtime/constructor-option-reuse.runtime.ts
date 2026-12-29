export {}
interface Options {
  enabled?: boolean
  size?: number
}
class Base {
  value = 0
  constructor(options?: Options) {
    if (options !== undefined) this.read(options)
  }
  read(options: Options): void {
    if (options.enabled) this.value += 10
    if (options.size !== undefined) this.value += options.size
  }
}
class Derived extends Base {
  constructor(options?: Options) {
    super(options)
  }
}
let calls = 0
function create(): Derived {
  calls++
  return new Derived()
}
class Example {
  first: Derived
  second: Derived
  third: Derived
  last: Derived
  constructor() {
    this.first = new Derived({ enabled: true, size: 4 })
    this.second = new Derived({ size: 2 })
    this.third = new Derived({ enabled: false })
    this.last = create()
  }
}
const sample = new Example()
console.log(sample.first.value, sample.second.value, sample.third.value, sample.last.value, calls)
//! expect: 14 2 0 0 1
//! emitted-once: gea::makeRef<gea_record_
