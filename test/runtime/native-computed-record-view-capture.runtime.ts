//! expect: 0.85 0.9 7.5,15.2
//! expect: 0.8 0 10,91
type Kind = 'green' | 'blue' | 'brown'
interface Look {
  scale: number
  amount: number
  limits: readonly [number, number]
}
const looks: Record<Kind, Look> = {
  green: { scale: 0.85, amount: 0.9, limits: [7.5, 15.2] },
  blue: { scale: 1.5, amount: 0.92, limits: [3.8, 19.5] },
  brown: { scale: 0.8, amount: 0, limits: [10, 91] }
}
function show(data?: Look) {
  if (data) console.log(data.scale, data.amount, data.limits.join(','))
}
function emit(kind: Kind) {
  const look = looks[kind]
  return () => show(look)
}
emit('green')()
emit('brown')()
