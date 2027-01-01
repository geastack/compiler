//! expect: 0 0.17
const look = { single: { scalp: [0, 0.17], face: [0.17, 0.17] } } as const
function sample(mane: boolean, loose: boolean) {
  const where = mane ? 'scalp' : 'face'
  return look.single[where][loose ? 0 : 1]
}
console.log(sample(true, true), sample(false, true))
