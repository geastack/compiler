// Deleting the oldest entry of a Map or Set with at least 32 slots leaves its
// storage slot behind until enough have accumulated to drop them in one pass;
// a smaller one erases the entry. None of that may be observable: a deleted
// key must stay deleted on every lookup path (the direct table of small
// integer keys, the hashed index, the short scan), and order, size,
// iterators, spreads and copies must read as in Node, including across a
// delete in the middle or at the newest end. Most collections below start
// with 40 entries so that their front deletes leave dead slots.

let seed = 4242
const next = (n: number): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed % n
}
const mix = (h: number, v: number): number => Math.imul(h ^ v, 16777619) >>> 0

const ids = new Map<number, string>()
for (let id = 0; id < 40; id++) ids.set(id, 'v' + id)
for (let id = 0; id < 10; id++) ids.delete(id)
console.log('direct', ids.has(0), ids.has(9), ids.get(10), ids.size)
ids.set(0.5, 'half')
console.log('hashed', ids.has(0), ids.has(9), ids.get(10), ids.get(0.5), ids.size)
ids.delete(25)
ids.delete(0.5)
ids.delete(10)
console.log('ids', [...ids.keys()].join(','), ids.size)

// Deletes after the head renumber the direct table from the head, and a Map
// that leaves the table with few live entries scans from the head, where a
// dead slot still holds its number.
const slots = new Map<number, number>()
for (let id = 0; id < 32; id++) slots.set(id, id)
for (let id = 0; id < 4; id++) slots.delete(id)
for (let id = 31; id >= 10; id--) slots.delete(id)
console.log('slots direct', slots.has(0), slots.has(3), slots.get(4), slots.get(9), slots.size)
slots.set(0.5, 0.5)
console.log('slots scan', slots.has(0), slots.has(3), slots.get(4), slots.has(0.5), [...slots.keys()].join(','))
const renumbered = new Map<number, number>()
for (let i = 0; i < 40; i++) renumbered.set(i, i)
for (let i = 0; i < 10; i++) renumbered.delete(i)
renumbered.delete(25)
let wrong = 0
for (let i = 0; i < 10; i++) if (renumbered.has(i)) wrong++
console.log('renumbered', wrong, renumbered.has(25), renumbered.get(26), renumbered.size)

const few = new Map<number, number>()
for (const key of [-1, -2, -3, -4, -5]) few.set(key, key * 2)
few.delete(-1)
console.log('few', few.has(-1), few.get(-2), [...few].map(([key, value]) => key + ':' + value).join(';'))

const names = new Map<string, number>()
for (let i = 0; i < 40; i++) names.set('n' + i, i)
for (let i = 0; i < 5; i++) names.delete('n' + i)
console.log('empty key', names.has(''), names.get('') ?? -1, names.has('n0'))
for (let i = 40; i < 80; i++) names.set('n' + i, i)
names.delete('n40')
names.delete('n79')
let found = 0
for (let i = 0; i < 80; i++) if (names.get('n' + i) === i) found++
console.log('names', found, names.size, [...names.keys()].slice(0, 3).join(','), [...names.keys()].slice(-2).join(','))

class Job {
  id: number
  constructor(id: number) {
    this.id = id
  }
}
const jobs = new Map<number, Job>()
for (let i = 0; i < 40; i++) jobs.set(i * 7 + 0.25, new Job(i))
const ran: string[] = []
for (const [key, job] of jobs) {
  jobs.delete(key)
  ran.push(job.id + '')
  if (job.id === 2) jobs.set(key, new Job(20))
  if (job.id === 6) jobs.delete(39 * 7 + 0.25)
  if (job.id === 30) break
}
console.log('walk', ran.slice(0, 10).join(','), ran.length, [...jobs.values()].map((job) => job.id).join(','), jobs.size)

const ring = new Map<number, number>()
for (let i = 0; i < 40; i++) ring.set(i, i)
for (let i = 0; i < 8; i++) ring.delete(i)
const order: number[] = []
for (const [key] of ring) {
  order.push(key)
  ring.delete(key)
  if (key < 20) ring.delete(key + 1)
  if (key === 23) ring.clear()
  if (key === 23) ring.set(100, 1)
}
console.log('clear walk', order.join(','), ring.size)

const fresh = new Map<string, number>()
for (let i = 0; i < 40; i++) fresh.set('f' + i, i)
for (let i = 0; i < 10; i++) fresh.delete('f' + i)
for (let i = 39; i > 20; i--) fresh.delete('f' + i)
const first = fresh.entries().next().value!
console.log('iterator', first[0] + '=' + first[1], [...fresh.values()].join(','))
console.log('fromEntries', JSON.stringify(Object.fromEntries(fresh)))
const view: ReadonlyMap<string, number> = fresh
console.log('view', view.size, view.has('f1'), [...view.keys()].join(','))

const queue = new Set<string>()
for (let i = 0; i < 40; i++) queue.add('q' + i)
for (let i = 0; i < 9; i++) queue.delete('q' + i)
console.log('set', queue.has('q0'), queue.has(''), queue.size, [...queue].slice(0, 2).join(','), Array.from(queue).length)
const copy = new Set(queue)
queue.delete('q35')
queue.delete('q39')
queue.add('q0')
console.log('set copy', copy.size, [...copy].slice(0, 2).join(','), [...queue].slice(-4).join(','), queue.size)
const drained: string[] = []
for (const member of queue) {
  queue.delete(member)
  drained.push(member)
  if (member === 'q32') queue.add('late')
}
console.log('set drain', drained.slice(-4).join(','), drained.length, queue.size)

// Number members: a dead slot keeps its number, so a deleted member must be
// gone from the hashed index too. A small Set erases instead.
const small = new Set<number>()
for (const v of [1, 2, 3, 4, 5]) small.add(v)
small.delete(1)
small.delete(2)
small.add(1)
console.log('small set', small.has(2), small.has(1), [...small].join(','))
const big = new Set<number>()
for (let i = 0; i < 40; i++) big.add(i * 1.5)
for (let i = 0; i < 10; i++) big.delete(i * 1.5)
let hits = 0
for (let i = 0; i < 40; i++) if (big.has(i * 1.5)) hits++
big.delete(30)
big.add(0)
console.log('big set', hits, big.size, big.has(0), big.has(13.5), big.has(15), [...big].slice(-3).join(','))

// A seeded mix biased to deleting the oldest key, checked against an array
// that records the order Node gives; once with integer keys only (the direct
// table) and once with fractional keys as well (the hashed index).
const runModel = (fractions: boolean): string => {
  const model = new Map<number, number>()
  const keys: number[] = []
  let h = 2166136261
  let largest = 0
  for (let step = 0; step < 20000; step++) {
    const op = next(20)
    if (op < 9 || keys.length === 0) {
      const key = fractions && next(5) === 0 ? next(1000) + 0.5 : next(3000)
      if (!model.has(key)) keys.push(key)
      model.set(key, step)
    } else if (op < 16) {
      model.delete(keys.shift()!)
    } else if (op < 18) {
      const at = next(keys.length)
      model.delete(keys[at]!)
      keys.splice(at, 1)
    } else h = mix(h, model.get(keys[next(keys.length)]!) ?? -1)
    h = mix(h, model.size)
    largest = Math.max(largest, model.size)
    if (step % 1000 === 0) for (const [k, v] of model) h = mix(mix(h, k | 0), v)
  }
  const modelKeys = [...model.keys()]
  return h + ' ' + model.size + ' ' + largest + ' ' + (keys.length === model.size && keys.every((key, at) => modelKeys[at] === key))
}
console.log('model integers', runModel(false))
console.log('model fractions', runModel(true))

//! expect: direct false false v10 30
//! expect: hashed false false v10 half 31
//! expect: ids 11,12,13,14,15,16,17,18,19,20,21,22,23,24,26,27,28,29,30,31,32,33,34,35,36,37,38,39 28
//! expect: slots direct false false 4 9 6
//! expect: slots scan false false 4 true 4,5,6,7,8,9,0.5
//! expect: renumbered 0 false 26 29
//! expect: few false -4 -2:-4;-3:-6;-4:-8;-5:-10
//! expect: empty key false -1 false
//! expect: names 73 73 n5,n6,n7 n77,n78
//! expect: walk 0,1,2,3,4,5,6,7,8,9 31 31,32,33,34,35,36,37,38,20 9
//! expect: clear walk 8,10,12,14,16,18,20,21,22,23,100 0
//! expect: iterator f10=10 10,11,12,13,14,15,16,17,18,19,20
//! expect: fromEntries {"f10":10,"f11":11,"f12":12,"f13":13,"f14":14,"f15":15,"f16":16,"f17":17,"f18":18,"f19":19,"f20":20}
//! expect: view 11 false f10,f11,f12,f13,f14,f15,f16,f17,f18,f19,f20
//! expect: set false false 31 q9,q10 31
//! expect: set copy 31 q9,q10 q36,q37,q38,q0 30
//! expect: set drain q37,q38,q0,late 31 0
//! expect: small set false true 3,4,5,1
//! expect: big set 30 30 true false true 57,58.5,0
//! expect: model integers 455159798 155 161 true
//! expect: model fractions 3960983318 184 197 true
