export {}

type Mount = { run: (value: number) => number }
type Update = { run: (value: number, previous: string) => string; extra?: number }

const table = (fn: Function): Record<string, any> => ({ run: fn })
const mounted = table((value: number) => value + 1) as unknown as Mount
const updated = table((value: number) => String(value * 2)) as unknown as Update

let selected: Mount | Update | null = null
function select(phase: number) {
  selected = phase === 1 ? mounted : updated
}
function run(value: number) {
  const invoke = selected!.run
  return invoke(value, '')
}

select(1)
if (run(3) !== 4) throw Error('mounting')
select(2)
if (run(3) !== '6') throw Error('updating')
console.log('receiver-layout callables dispatched')
