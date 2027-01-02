//! expect: 0.15
//! expect: 0.53
interface Sample {
  at: readonly [number, number]
  tone: number
}
const pairs: Record<'left' | 'right', readonly Sample[]> = {
  left: [{ at: [0.15, 0.64], tone: 0.54 }],
  right: [{ at: [0.53, 0.6], tone: 0.66 }]
}
console.log(pairs.left[0]!.at[0])
console.log(pairs.right[0]!.at[0])
