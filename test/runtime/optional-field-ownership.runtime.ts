export {}
let calls = 0
class Part {
  value: number
  constructor(value: number) {
    calls++
    if (value < 0) throw new Error('failed')
    this.value = value
  }
}
class Inherited extends Part {}
class Container {
  inherited?: Inherited
  install(): void {
    this.inherited = new Inherited(4)
  }
  part?: Part
  replace(value: number): void {
    this.part = new Part(value)
  }
}
const container = new Container()
console.log(container.part === undefined)
container.replace(1)
const first = container.part!
container.replace(2)
try {
  container.replace(-1)
} catch {
  console.log(first.value, container.part!.value, calls)
}
container.install()
console.log(container.inherited!.value, calls)
//! expect: true
//! expect: 1 2 3
//! expect: 4 4
//! emitted-lacks: ->inherited = (gea_sum_widen
//! emitted-lacks: ->part = (gea_sum_widen
