//! expect: -1
//! expect: 1
//! expect: 1
//! expect: 1
//! expect: 0.03
//! expect: 0
type Sample = ((x: number, y: number) => number) & { above?(x: number, y: number): boolean }
class Surface {
  enabled = true
  readonly sample: Sample = Object.assign((x: number, y: number) => (this.enabled ? x : y), {
    above: (x: number, y: number) => this.enabled && x > y
  })
}
function makeConsumer() {
  let sample: Sample | null = null
  function run() {
    const level = sample ? sample(1, 2) : 0
    if (sample && level > 0 && level < 2) console.log(level)
    if (sample) {
      const front = sample(1, 2),
        back = sample(2, 1)
      const edge = !sample.above || sample.above(front, back) || sample.above(back, front) ? (sample.above ? 0.03 : 1) : Infinity
      console.log(edge)
    }
  }
  return {
    run,
    set(value: Sample | null) {
      sample = value
    }
  }
}
const consumer = makeConsumer()
function update(source?: ((x: number, y: number) => number) | null) {
  const sample = (x: number, y: number) => (source ? source(x, y) : 0)
  console.log(sample(1, 2))
  consumer.set(source ?? null)
  consumer.run()
}
function tick(actor: { sample?: Sample }) {
  const sample = (Reflect.get(actor, 'sample') as Sample | undefined) ?? new Surface().sample
  update(sample)
}
tick({ sample: (x, y) => x - y })
tick({})
update()
